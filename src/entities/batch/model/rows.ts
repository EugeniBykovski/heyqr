import { layoutCapacity, parseWebsiteUrl, type Layout } from "@heyqr/qr-core";
import {
  BATCH_MAX_CELL,
  BATCH_MAX_ROWS,
  entryName,
  fill,
  ID_VARIABLE,
  rowFilename,
  templateVariables,
  type BatchFormat,
  type BatchPatterns,
} from "./template";

/*
 * HEY-213: checking every row before a batch starts. The wizard shows these results (counts, chips, a row's detail);
 * the server runs the same function on the launch request and refuses one with any problem, so nothing reaches the
 * worker that couldn't be generated.
 */

export const ROW_ISSUES = [
  "blank_id",
  "missing_value",
  "duplicate_id",
  "invalid_filename",
  "filename_collision",
  "unsupported_content",
  "too_long",
] as const;
export type RowIssue = (typeof ROW_ISSUES)[number];

/** Which spreadsheet column fills each template variable (lowercase variable → column name). */
export type ColumnMapping = Record<string, string>;

export type CheckedRow = {
  /** The row's number in the sheet, counting the header as row 1 (what Excel shows). */
  sheetRow: number;
  /** The mapped values, by variable. */
  values: Record<string, string>;
  id: string;
  /** Exactly what the code will hold. */
  payload: string;
  caption: string;
  /** The file's name in the ZIP (normalized like every HeyQR ZIP). */
  filename: string;
  /** An accepted collision fix ("-2"), when there is one. */
  suffix?: number;
  issue: RowIssue | null;
  /** For duplicate IDs and colliding names: the sheet row that keeps the value. For missing values: the variable. */
  ref?: { sheetRow?: number; variable?: string; bytes?: number; maxBytes?: number };
};

export type CheckResult =
  | { ok: false; problem: "unmapped"; unmapped: string[] }
  | { ok: false; problem: "too_many_rows"; rows: number; max: number }
  | { ok: true; rows: CheckedRow[]; valid: number; invalid: number; counts: Record<RowIssue, number> };

/** Variables of the template that no column fills yet. */
export function unmappedVariables(patterns: BatchPatterns, header: string[], mapping: ColumnMapping): string[] {
  return templateVariables(patterns).filter((v) => !mapping[v] || !header.includes(mapping[v]));
}

/** A first guess at the mapping: a column named like the variable ("ID", "id", " Id "). */
export function guessMapping(patterns: BatchPatterns, header: string[]): ColumnMapping {
  const out: ColumnMapping = {};
  for (const v of templateVariables(patterns)) {
    const col = header.find((h) => h.trim().toLowerCase() === v);
    if (col) out[v] = col;
  }
  return out;
}

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

/** The code's exact content for a row: a website address normalized as the editor does, or the text as written. */
export function rowPayload(patterns: BatchPatterns, values: Record<string, string>): { ok: true; payload: string } | { ok: false } {
  const raw = fill(patterns.content, values);
  if (patterns.kind === "url") {
    const parsed = parseWebsiteUrl(raw);
    return parsed.ok ? { ok: true, payload: parsed.url } : { ok: false };
  }
  return raw && !CONTROL.test(raw) ? { ok: true, payload: raw } : { ok: false };
}

/**
 * Checks rows against a template. `rows` are the sheet's data rows (`header` order); `sheetRows` their original row
 * numbers when some were skipped (default: consecutive from row 2). The first row keeps a duplicated ID or file name;
 * later ones are flagged.
 */
export function checkRows(input: {
  patterns: BatchPatterns;
  layout: Layout;
  format: BatchFormat;
  header: string[];
  rows: string[][];
  mapping: ColumnMapping;
  sheetRows?: number[];
  /** Per row (same order as `rows`): an accepted filename suffix (2, 3, …) or nothing. */
  suffixes?: (number | null | undefined)[];
}): CheckResult {
  const { patterns, layout, format, header, rows, mapping } = input;
  const unmapped = unmappedVariables(patterns, header, mapping);
  if (unmapped.length) return { ok: false, problem: "unmapped", unmapped };
  if (rows.length > BATCH_MAX_ROWS) return { ok: false, problem: "too_many_rows", rows: rows.length, max: BATCH_MAX_ROWS };
  const vars = templateVariables(patterns);
  const colOf = Object.fromEntries(vars.map((v) => [v, header.indexOf(mapping[v] ?? "")]));
  const ids = new Map<string, number>();
  const names = new Map<string, number>();
  const counts = Object.fromEntries(ROW_ISSUES.map((k) => [k, 0])) as Record<RowIssue, number>;
  const out: CheckedRow[] = rows.map((cells, i) => {
    const sheetRow = input.sheetRows?.[i] ?? i + 2;
    const values = Object.fromEntries(vars.map((v) => [v, cells[colOf[v] ?? -1] ?? ""]));
    const id = values[ID_VARIABLE] ?? "";
    const caption = fill(patterns.caption, values);
    const suffix = input.suffixes?.[i] ?? undefined;
    const file = rowFilename(patterns.filename, values, suffix);
    const filename = file.ok ? entryName(file.raw, format) : fill(patterns.filename, values);
    const payload = rowPayload(patterns, values);
    const row: CheckedRow = {
      sheetRow,
      values,
      id,
      payload: payload.ok ? payload.payload : fill(patterns.content, values),
      caption,
      filename,
      issue: null,
    };
    const blank = vars.find((v) => !values[v]?.trim());
    if (!id.trim()) row.issue = "blank_id";
    else if (blank) {
      row.issue = "missing_value";
      row.ref = { variable: blank };
    } else if (vars.some((v) => (values[v]?.length ?? 0) > BATCH_MAX_CELL) || !payload.ok) row.issue = "unsupported_content";
    else {
      const cap = layoutCapacity(layout, payload.payload);
      if (!cap.ok) {
        row.issue = "too_long";
        row.ref = { bytes: cap.bytes, maxBytes: cap.maxBytes };
      } else if (!file.ok) row.issue = "invalid_filename";
      else if (ids.has(id)) {
        row.issue = "duplicate_id";
        row.ref = { sheetRow: ids.get(id) };
      } else if (names.has(filename.toLowerCase())) {
        row.issue = "filename_collision";
        row.ref = { sheetRow: names.get(filename.toLowerCase()) };
      }
    }
    // Only a row that will be generated claims its ID and file name.
    if (!row.issue) {
      ids.set(id, sheetRow);
      names.set(filename.toLowerCase(), sheetRow);
    } else counts[row.issue]++;
    return row;
  });
  const invalid = out.filter((r) => r.issue).length;
  return { ok: true, rows: out, valid: out.length - invalid, invalid, counts };
}

/**
 * BT-12 "Add -2 to this filename": the smallest suffix (2, 3, …) that gives this row a name no other row of the check
 * has (compared after the ZIP's normalization, without case). Deterministic: the same rows give the same suggestion.
 * The wizard applies it only when the owner accepts, and the rows are checked again with it.
 */
export function suggestSuffix(rows: CheckedRow[], index: number, patterns: BatchPatterns, format: BatchFormat): number | null {
  const row = rows[index];
  if (!row) return null;
  const taken = new Set(rows.flatMap((r, i) => (i === index ? [] : [r.filename.toLowerCase()])));
  for (let n = 2; n < 1000; n++) {
    const file = rowFilename(patterns.filename, row.values, n);
    if (!file.ok) return null;
    if (!taken.has(entryName(file.raw, format).toLowerCase())) return n;
  }
  return null;
}
