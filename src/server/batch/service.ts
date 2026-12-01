import "server-only";
import { z } from "zod";
import {
  BATCH_FORMATS,
  BATCH_MAX_CELL,
  BATCH_MAX_ROWS,
  checkRows,
  PAYLOAD_KINDS,
  templateProblems,
  type BatchPatterns,
  type RowIssue,
} from "@/entities/batch";
import { createLayoutRecord, readLayoutRecord } from "@/entities/qr/model/design-schema";
import { db } from "../db";
import { newId } from "../db/ids";
import { storeLogos } from "../qr/logo-assets";
import { logoStore } from "../storage/s3";
import { createTemplate, launchJob, reviseTemplate, templateRevision, type PrepareDesign } from "./jobs";
import { batchStore } from "./store";

/*
 * HEY-213: Batch Studio as the routes and actions use it, for the signed-in owner only. The server checks everything
 * again: the template's patterns, and on launch every row with the same rules the wizard showed (checkRows), against the
 * exact revision being launched. A launch with any problem row, more rows than the technical limit or an unmapped
 * variable is refused; nothing is written.
 */

const patternsSchema = z.object({
  kind: z.enum(PAYLOAD_KINDS),
  content: z.string().max(BATCH_MAX_CELL),
  filename: z.string().max(200),
});

export const saveTemplateSchema = z.object({
  templateId: z.string().min(1).max(64).optional(),
  name: z.string().max(200),
  layout: z.unknown(),
  editor: z.unknown().optional(),
  patterns: patternsSchema,
});

export type SaveTemplateResult =
  { ok: true; templateId: string; revision: number } | { ok: false; error: "invalid" | "not_found"; problems?: string[] };

const prepareFor = (userId: string): PrepareDesign | undefined => {
  const store = logoStore();
  return store ? (tx, design) => storeLogos(tx, store, userId, design, newId) : undefined;
};

/** Saves the editor's design as a new template, or as the next revision of the owner's template. */
export async function saveTemplate(userId: string, raw: unknown): Promise<SaveTemplateResult> {
  const parsed = saveTemplateSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const input = parsed.data;
  const design = createLayoutRecord(input.layout, input.editor);
  if (!design) return { ok: false, error: "invalid" };
  // The caption pattern is the editor's caption ("Serial {{id}}"); a layout without a caption has none.
  const caption = design.layout.preset === "qr" ? "" : design.layout.caption.text;
  const patterns: BatchPatterns = { ...input.patterns, caption };
  const problems = templateProblems(input.name, patterns);
  if (problems.length) return { ok: false, error: "invalid", problems };
  const record = { name: input.name, design, patterns };
  const saved = input.templateId
    ? await reviseTemplate(db, userId, input.templateId, record, newId, prepareFor(userId))
    : await createTemplate(db, userId, record, newId, prepareFor(userId));
  if (!saved) return { ok: false, error: input.templateId ? "not_found" : "invalid" };
  return { ok: true, templateId: saved.templateId, revision: saved.revision };
}

export const launchSchema = z.object({
  templateId: z.string().min(1).max(64),
  revision: z.number().int().positive(),
  format: z.enum(BATCH_FORMATS),
  idempotencyKey: z.string().min(8).max(100),
  sourceName: z.string().max(200),
  header: z.array(z.string().max(200)).min(1).max(50),
  rows: z
    .array(z.array(z.string().max(BATCH_MAX_CELL)))
    .min(1)
    .max(BATCH_MAX_ROWS + 1),
  sheetRows: z.array(z.number().int().positive()),
  /** Accepted collision fixes (BT-12), per row: a filename suffix or null. The names are checked again here. */
  suffixes: z.array(z.number().int().min(2).max(999).nullable()).optional(),
  mapping: z.record(z.string(), z.string()),
  skipped: z.number().int().min(0).max(1_000_000),
});

export type LaunchResult =
  | { ok: true; jobId: string; created: boolean }
  | {
      ok: false;
      status: number;
      error: "invalid" | "not_found" | "unmapped" | "too_many_rows" | "rows_invalid" | "storage_unavailable";
      detail?: unknown;
    };

export async function launch(userId: string, raw: unknown): Promise<LaunchResult> {
  const parsed = launchSchema.safeParse(raw);
  if (
    !parsed.success ||
    parsed.data.sheetRows.length !== parsed.data.rows.length ||
    (parsed.data.suffixes && parsed.data.suffixes.length !== parsed.data.rows.length)
  )
    return { ok: false, status: 400, error: "invalid" };
  const input = parsed.data;
  if (!batchStore()) return { ok: false, status: 503, error: "storage_unavailable" };
  const found = await templateRevision(db, userId, input.templateId, input.revision);
  if (!found) return { ok: false, status: 404, error: "not_found" };
  const read = readLayoutRecord(found.revision.design);
  if (!read.ok) return { ok: false, status: 409, error: "invalid" };
  const checked = checkRows({
    patterns: found.revision.patterns,
    layout: read.value.layout,
    format: input.format,
    header: input.header,
    rows: input.rows,
    mapping: input.mapping,
    sheetRows: input.sheetRows,
    suffixes: input.suffixes,
  });
  if (!checked.ok) return { ok: false, status: 422, error: checked.problem, detail: checked };
  if (checked.invalid) {
    const problems = checked.rows.flatMap((r) => (r.issue ? [{ sheetRow: r.sheetRow, issue: r.issue as RowIssue }] : [])).slice(0, 50);
    return { ok: false, status: 422, error: "rows_invalid", detail: { invalid: checked.invalid, counts: checked.counts, problems } };
  }
  const result = await launchJob(
    db,
    userId,
    {
      templateId: input.templateId,
      revisionId: found.revision.id,
      format: input.format,
      idempotencyKey: input.idempotencyKey,
      sourceName: input.sourceName,
      skipped: input.skipped,
      rows: checked.rows.map((r) => ({
        sheetRow: r.sheetRow,
        id: r.id,
        values: r.values,
        payload: r.payload,
        caption: r.caption,
        filename: r.filename,
      })),
    },
    newId,
  );
  if (!result.ok) return { ok: false, status: 404, error: "not_found" };
  return { ok: true, jobId: result.job.id, created: result.created };
}
