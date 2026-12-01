import { parseWebsiteUrl } from "@heyqr/qr-core";
import { asciiEntryName } from "../../../shared/lib/zip-name";

/*
 * HEY-213 Batch Studio templates: the QR content, the printed caption and the file name of every label are patterns
 * with variables ({{id}}, {{sku}}) filled from one spreadsheet row. Shared by the editor (Save as batch template), the
 * batch wizard and the server, which checks every launch again with this same code.
 */

/** MVP technical limits, shown before launch and enforced by the server. */
export const BATCH_MAX_ROWS = 10_000;
export const BATCH_MAX_CELL = 2_000;
export const BATCH_MAX_VARIABLES = 8;
export const BATCH_MAX_FILENAME = 120;
export const BATCH_MAX_NAME = 60;
/** The largest upload read in the browser (10,000 rows of a few columns fit easily). */
export const BATCH_MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export const BATCH_FORMATS = ["svg", "png"] as const;
export type BatchFormat = (typeof BATCH_FORMATS)[number];

/** MVP: Static QR only, holding a website address or plain text. */
export const PAYLOAD_KINDS = ["url", "text"] as const;
export type PayloadKind = (typeof PAYLOAD_KINDS)[number];

/** The variable every file name must use: the row's ID (the manifest's `id`). */
export const ID_VARIABLE = "id";

export type BatchPatterns = {
  kind: PayloadKind;
  /** The code's content, e.g. "https://brand.com/products/{{id}}" or "{{id}}". */
  content: string;
  /** The printed caption, e.g. "Serial {{id}}" (the editor's caption; empty when the layout has none). */
  caption: string;
  /** The file name, e.g. "product-{{id}}.svg"; its extension always follows the chosen format. */
  filename: string;
};

const VAR = /\{\{\s*([A-Za-z][A-Za-z0-9_]{0,31})\s*\}\}/g;

/** The variables a pattern uses, in order of first use (names compared without case, kept lowercase). */
export function variablesOf(...patterns: string[]): string[] {
  const out: string[] = [];
  for (const p of patterns) for (const m of p.matchAll(VAR)) if (m[1] && !out.includes(m[1].toLowerCase())) out.push(m[1].toLowerCase());
  return out;
}

export const templateVariables = (p: BatchPatterns) => variablesOf(p.content, p.caption, p.filename);

/** The pattern with each variable replaced by the row's value (lowercase variable names). */
export const fill = (pattern: string, values: Record<string, string>) =>
  pattern.replace(VAR, (_, name: string) => values[name.toLowerCase()] ?? "");

/** "product-{{id}}.svg" → "product-{{id}}": the format decides the extension. */
export const filenameStem = (pattern: string) => pattern.trim().replace(/\.(svg|png)$/i, "");

/** The file name pattern as shown for a format: "product-{{id}}.png". */
export const filenameFor = (pattern: string, format: BatchFormat) => `${filenameStem(pattern)}.${format}`;

/** Characters no file name may hold on Windows or macOS, and control characters. */
const ILLEGAL = /[/\\:*?"<>|\u0000-\u001f\u007f]/;

export type TemplateProblem =
  | "name_empty"
  | "name_too_long"
  | "content_empty"
  | "content_invalid_url"
  | "filename_needs_id"
  | "filename_invalid"
  | "too_many_variables";

/** What keeps a template from being saved (the same rules the server applies). */
export function templateProblems(name: string, p: BatchPatterns): TemplateProblem[] {
  const out: TemplateProblem[] = [];
  if (!name.trim()) out.push("name_empty");
  else if ([...name.trim()].length > BATCH_MAX_NAME) out.push("name_too_long");
  if (!p.content.trim()) out.push("content_empty");
  // A URL pattern must make a website address with any simple value ("x") in its variables.
  else if (p.kind === "url" && !parseWebsiteUrl(fill(p.content, Object.fromEntries(templateVariables(p).map((v) => [v, "x"])))).ok)
    out.push("content_invalid_url");
  if (!variablesOf(p.filename).includes(ID_VARIABLE)) out.push("filename_needs_id");
  else if (ILLEGAL.test(fill(filenameStem(p.filename), { [ID_VARIABLE]: "x" })) || !filenameStem(p.filename).trim())
    out.push("filename_invalid");
  if (templateVariables(p).length > BATCH_MAX_VARIABLES) out.push("too_many_variables");
  return out;
}

/** A row's file name before ZIP normalization, or why it can't be one. */
export function rowFilename(
  stemPattern: string,
  values: Record<string, string>,
  suffix?: number | null,
): { ok: true; raw: string } | { ok: false } {
  const base = fill(filenameStem(stemPattern), values).trim();
  // HEY-213 (BT-12): an accepted collision fix appends "-2", "-3", … to this row's file name only.
  const raw = base && suffix ? `${base}-${suffix}` : base;
  if (!raw || ILLEGAL.test(raw) || [...raw].length > BATCH_MAX_FILENAME || /^\.+$/.test(raw)) return { ok: false };
  return { ok: true, raw };
}

/** The ZIP entry name for a row: the same ASCII normalization as every HeyQR ZIP (zip-name.ts), with the format's extension. */
export const entryName = (raw: string, format: BatchFormat) => asciiEntryName(raw, format, "label");

/** The sample IDs the design previews with (BT-03): real values come from the owner's file. */
export const SAMPLE_IDS = ["000124", "000125", "000126"] as const;

/** Sample values for a template's variables: the sample ID for {{id}}, the variable's own name for the others. */
export const sampleValues = (patterns: BatchPatterns, id: string) =>
  Object.fromEntries(templateVariables(patterns).map((v) => [v, v === ID_VARIABLE ? id : v]));

/** BT-11 "Remove “/”": the ID without the characters a file name can't hold (empty when nothing is left). */
export const withoutIllegal = (id: string) => id.replace(new RegExp(ILLEGAL.source, "g"), "").trim();
