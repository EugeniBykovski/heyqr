/**
 * `pnpm qr:purge`: the one-time cleanup of soft-deleted QR codes, with the scheduled job's logic (server/qr/purge-qr.ts).
 *
 * Read-only by default: prints the target database, the codes eligible now (deleted_at set and the Undo window plus
 * the grace hour over), the rows each table would lose, the blocked codes with the records that block them, and old
 * drafts that were never deleted. Age or draft status alone never selects a code.
 *
 *   pnpm qr:purge                         dry run
 *   pnpm qr:purge --apply                 purge the eligible codes shown by the dry run (then the storage queue)
 *   pnpm qr:purge --delete-drafts=a,b     soft-delete these listed drafts (Undo-able like any delete; the job removes
 *                                         them after the window). Only ids the dry run listed are accepted.
 *
 * Production also needs CONFIRM_PRODUCTION_PURGE=1 for --apply or --delete-drafts. Plain module: builds its own clients.
 */
import { DeleteObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { EnvConfigError } from "../../shared/config/app-env";
import { softDeleteQrCodes } from "../qr/delete-qr";
import type { LogoStore } from "../qr/logo-assets";
import { oldUndeletedDrafts, PURGE_GRACE_MS, purgeCutoff, purgeScope, runQrPurge } from "../qr/purge-qr";
import * as schema from "./schema";
import { assertAllowed, describeDatabaseUrl, resolveDbTarget, runtimeUrl } from "./target";

const DRAFT_AGE_MS = 90 * 24 * 60 * 60 * 1000;

function store(): LogoStore | null {
  const { S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_ENDPOINT } = process.env;
  if (!S3_REGION || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) return null;
  const s3 = new S3Client({
    region: S3_REGION,
    endpoint: S3_ENDPOINT || undefined,
    forcePathStyle: Boolean(S3_ENDPOINT),
    credentials: { accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY },
  });
  return {
    put: async () => undefined,
    get: async () => null,
    remove: async (Key) => void (await s3.send(new DeleteObjectCommand({ Bucket: S3_BUCKET, Key }))),
  };
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const drafts = (args.find((a) => a.startsWith("--delete-drafts="))?.split("=")[1] ?? "").split(",").filter(Boolean);
  const target = resolveDbTarget();
  const url = runtimeUrl();
  if (apply || drafts.length) assertAllowed("purge", target, url);
  const pool = new Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 10_000 });
  const db = drizzle(pool, { schema, casing: "snake_case" });
  try {
    const now = new Date();
    const scope = await purgeScope(db, now);
    const old = await oldUndeletedDrafts(db, new Date(now.getTime() - DRAFT_AGE_MS));
    console.log(`Target: ${target} database ${describeDatabaseUrl(url)}`);
    console.log(`Mode: ${apply ? "APPLY" : drafts.length ? "SOFT-DELETE LISTED DRAFTS" : "dry run (nothing is changed)"}`);
    console.log(
      `Eligible: deleted_at set, older than the Undo window + ${PURGE_GRACE_MS / 60_000} min (at or before ${purgeCutoff(now).toISOString()})`,
    );
    console.log(`\nRows removed by table:`);
    for (const [t, n] of Object.entries(scope.counts)) console.log(`  ${t.padEnd(24)} ${n}`);
    console.log(`Rows kept, link to the code set to null:`);
    for (const [t, n] of Object.entries(scope.detached)) console.log(`  ${t.padEnd(24)} ${n}`);
    console.log(`\nEligible QR ids (${scope.ids.length}):`);
    for (const id of scope.ids) console.log(`  ${id}`);
    console.log(`\nBlocked (soft-deleted, kept; ${new Set(scope.blocked.map((b) => b.qrCodeId)).size} codes):`);
    for (const b of scope.blocked) console.log(`  ${b.qrCodeId}  ${b.table} ${b.recordId}`);
    console.log(`\nOld drafts never deleted (${old.length}, older than 90 days; NOT selected, pass --delete-drafts=<ids> to choose):`);
    for (const d of old) console.log(`  ${d.id}  updated ${d.updatedAt.toISOString()}`);

    if (drafts.length) {
      const listed = new Map(old.map((d) => [d.id, d.userId]));
      const unknown = drafts.filter((id) => !listed.has(id));
      if (unknown.length) throw new EnvConfigError(`Not in the listed old drafts: ${unknown.join(", ")}`);
      let n = 0;
      for (const id of drafts) n += (await softDeleteQrCodes(db, listed.get(id) ?? "", [id], now)).length;
      console.log(`\nSoft-deleted ${n} draft(s); the scheduled cleanup removes them once the Undo window and grace are over.`);
    }
    if (apply) {
      const run = await runQrPurge(db, store(), { now, budgetMs: 10 * 60_000, maxBatches: 10_000 });
      console.log(
        `\nApplied: ${run.purged} code(s) removed in ${run.batches} batch(es); ${run.queuedFiles} file(s) queued, ${run.files.removed} removed, ${run.files.failed} to retry.`,
      );
    }
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof EnvConfigError ? error.message : error);
  process.exitCode = 1;
});
