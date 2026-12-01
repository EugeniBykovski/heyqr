import "server-only";
import { randomUUID } from "node:crypto";
import { pngPixelSize, PNG_DEFAULTS, type Layout } from "@heyqr/qr-core";
import { decodeImage, decodeSvg } from "@heyqr/qr-core/verify";
import { eq } from "drizzle-orm";
import { manifestCsv, type ManifestRow } from "@/entities/batch";
import { readLayoutRecord } from "@/entities/qr/model/design-schema";
import { db } from "../db";
import * as schema from "../db/schema";
import { renderExport } from "../qr/export";
import { resolveLogos } from "../qr/logo-assets";
import { asciiEntryName, ZipWriter, zipEntryNamer } from "../qr/zip";
import { logoStore } from "../storage/s3";
import {
  claimFinishes,
  claimRows,
  completeFinish,
  completeRow,
  failExhausted,
  jobRowsAll,
  type FinishClaim,
  type RowClaim,
  type RowResult,
} from "./jobs";
import { batchStore, rowFileKey, zipKey, type BatchStore } from "./store";

/*
 * HEY-213 Batch Studio's background worker. Runs from the launch and retry requests (after the response) and from the
 * scheduled route /api/cron/batch, which picks up anything left: a batch keeps going after the browser closes, and a run
 * that died mid-way is resumed when its rows' leases run out (server/batch/jobs.ts).
 *
 * Every row is rendered by the paid export's renderer (renderExport: same layout, fonts and logos), then the file
 * itself is decoded with ZXing and must equal the row's expected payload exactly: a PNG as stored, an SVG through a
 * raster render of the exported SVG. Only then is the file stored and the row verified; anything else is a failed row
 * with its reason. Concurrency is bounded per run (CONCURRENCY rows at a time); rendering and decoding are CPU work.
 */
const CONCURRENCY = 2;
const CLAIM = 12;
export const WORKER_BUDGET_MS = 240_000;

type Rendering = { layout: Layout; pngDpi: number };

async function pool<T>(items: T[], size: number, work: (item: T) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length) {
        const item = items[i++];
        if (item !== undefined) await work(item);
      }
    }),
  );
}

/** The revision's label design with its logos resolved from private storage (for its owner only). */
async function loadRendering(revisionId: string, userId: string): Promise<Rendering | null> {
  const rev = await db.query.batchTemplateRevision.findFirst({ where: eq(schema.batchTemplateRevision.id, revisionId) });
  if (!rev || rev.userId !== userId) return null;
  const store = logoStore();
  const [record] = store ? await resolveLogos(db, store, userId, [rev.design]) : [rev.design];
  const read = readLayoutRecord(record);
  return read.ok ? { layout: read.value.layout, pngDpi: rev.pngDpi } : null;
}

/** Renders, decodes and stores one row; returns its result. */
export async function renderRow(store: BatchStore, rendering: Rendering, claim: RowClaim): Promise<RowResult> {
  const L: Layout = { ...rendering.layout, caption: { ...rendering.layout.caption, text: claim.caption } };
  let out: Awaited<ReturnType<typeof renderExport>>;
  try {
    out = await renderExport(L, claim.payload, claim.format, L.unit === "mm" ? { dpi: rendering.pngDpi } : { scale: PNG_DEFAULTS.scale });
  } catch (e) {
    return { status: "failed", error: e instanceof Error && e.name === "ExportSizeError" ? "render_size" : "render_failed" };
  }
  const body = new Uint8Array(out.body);
  let decoded: string | null;
  try {
    if (claim.format === "png") decoded = await decodeImage(body);
    else {
      // The exported SVG itself, rasterized near its print resolution.
      const px = pngPixelSize(L, L.unit === "mm" ? { dpi: rendering.pngDpi } : { scale: PNG_DEFAULTS.scale });
      decoded = await decodeSvg(Buffer.from(body).toString("utf8"), Math.max(600, Math.min(2400, px.ok ? px.width : 720)));
    }
  } catch {
    return { status: "failed", error: "decode_failed" };
  }
  if (decoded === null) return { status: "failed", error: "undecodable" };
  if (decoded !== claim.payload) return { status: "failed", error: "decode_mismatch", decoded };
  const key = rowFileKey(claim.userId, claim.jobId, claim.rowId, claim.format);
  try {
    await store.put(key, body, out.contentType);
  } catch {
    return { status: "failed", error: "storage_failed", decoded };
  }
  return { status: "verified", fileKey: key, bytes: body.byteLength, decoded };
}

const verificationOf = (r: typeof schema.batchRow.$inferSelect, missing: Set<string>) =>
  r.status === "verified" && !missing.has(r.id)
    ? r.round
      ? `verified (retry ${r.round})`
      : "verified"
    : `failed: ${missing.has(r.id) ? "file_missing" : (r.error ?? "unknown")}`;

/** The ZIP's file name: the template's name and the batch number, marked when it holds only part of the batch. */
export function zipNameFor(templateName: string, number: number, partial: boolean) {
  const stem = asciiEntryName(templateName, "zip", "batch").replace(/\.zip$/, "");
  return `${stem}-b-${number}${partial ? "-partial" : ""}.zip`;
}

/** Builds and stores the job's ZIP (verified files + manifest.csv), then records the round. */
async function finishJob(store: BatchStore, claim: FinishClaim) {
  const { job } = claim;
  const template = await db.query.batchTemplate.findFirst({ where: eq(schema.batchTemplate.id, job.templateId) });
  const rows = await jobRowsAll(db, job.id);
  const verified = rows.filter((r) => r.status === "verified" && r.fileKey);
  const missing = new Set<string>();
  const entryName = zipEntryNamer("label");
  // Names were checked unique (after this same normalization) at launch; the namer keeps them so and inside the archive.
  const names = new Map(verified.map((r) => [r.id, entryName(r.filename.replace(/\.(svg|png)$/i, ""), job.format)]));
  async function* chunks() {
    const zip = new ZipWriter();
    // Files in order, fetched a few at a time.
    for (let i = 0; i < verified.length; i += 8) {
      const slice = verified.slice(i, i + 8);
      const datas = await Promise.all(slice.map((r) => (r.fileKey ? store.get(r.fileKey).catch(() => null) : Promise.resolve(null))));
      for (const [j, r] of slice.entries()) {
        const data = datas[j];
        const name = names.get(r.id);
        if (!data || !name) {
          missing.add(r.id);
          continue;
        }
        yield* zip.entry(name, data);
      }
    }
    const manifest: ManifestRow[] = rows.map((r) => ({
      id: r.itemId,
      payload: r.payload,
      filename: names.get(r.id) ?? r.filename,
      verification: verificationOf(r, missing),
    }));
    yield* zip.entry("manifest.csv", Buffer.from(manifestCsv(manifest), "utf8"));
    yield zip.end();
  }
  const failed = rows.some((r) => r.status !== "verified");
  // The name says "partial" when any row failed; it's decided before streaming (a missing file is reported in the manifest).
  const name = zipNameFor(template?.name ?? "batch", job.number, failed);
  const key = zipKey(job.userId, job.id, job.retries, name);
  await store.putStream(key, chunks(), "application/zip", `attachment; filename="${name}"`);
  if (missing.size) {
    for (const r of rows.filter((x) => missing.has(x.id)))
      await db.update(schema.batchRow).set({ status: "failed", error: "file_missing" }).where(eq(schema.batchRow.id, r.id));
  }
  return completeFinish(db, claim, { key, name, files: verified.length - missing.size, partial: failed || missing.size > 0 });
}

export type WorkerSummary = { processed: number; verified: number; failed: number; finished: number; stale: number };

/** One worker run: rows until the budget is spent or none are left, then any jobs that are ready to finish. */
export async function runBatchWorker(options: { budgetMs?: number } = {}): Promise<WorkerSummary> {
  const summary: WorkerSummary = { processed: 0, verified: 0, failed: 0, finished: 0, stale: 0 };
  const store = batchStore();
  if (!store) return summary;
  const started = Date.now();
  const budget = options.budgetMs ?? WORKER_BUDGET_MS;
  const token = randomUUID();
  const renderings = new Map<string, Promise<Rendering | null>>();
  while (Date.now() - started < budget) {
    const claims = await failExhausted(db, await claimRows(db, CLAIM, token));
    if (!claims.length) break;
    await pool(claims, CONCURRENCY, async (claim) => {
      const key = `${claim.revisionId}:${claim.userId}`;
      if (!renderings.has(key)) renderings.set(key, loadRendering(claim.revisionId, claim.userId));
      const rendering = await renderings.get(key);
      const result: RowResult = rendering ? await renderRow(store, rendering, claim) : { status: "failed", error: "template_missing" };
      const applied = await completeRow(db, claim, result);
      if (!applied) summary.stale++;
      else {
        summary.processed++;
        if (result.status === "verified") summary.verified++;
        else summary.failed++;
      }
    });
  }
  for (;;) {
    const finishes = await claimFinishes(db, token);
    if (!finishes.length) break;
    for (const f of finishes) if (await finishJob(store, f)) summary.finished++;
  }
  return summary;
}
