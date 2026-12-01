/*
 * HEY-213 Batch Studio: reading a spreadsheet as text. One parser for a CSV upload and for cells pasted from Excel or
 * Google Sheets, in the browser (column mapping, previews) and on the server (the launch is checked again there).
 *
 * Every cell stays a string exactly as written, so "000124" keeps its leading zeros. Quoted fields (RFC 4180: commas,
 * line breaks and "" inside quotes), a UTF-8 byte-order mark, and CRLF, LF or CR line endings are handled. The
 * delimiter is a tab when the first line has one (a paste from a sheet), otherwise the more frequent of comma and
 * semicolon outside quotes (European Excel saves CSV with semicolons). A single column has no delimiter at all.
 */

export type Delimiter = "," | ";" | "\t";

export type Table = { header: string[]; rows: string[][]; delimiter: Delimiter };

export type TableProblem = "empty" | "no_rows" | "unclosed_quote" | "duplicate_column" | "empty_column";

/** The delimiter of a sheet's text, judged from its first line (outside quotes). */
export function detectDelimiter(text: string): Delimiter {
  let inQuotes = false;
  const counts = { ",": 0, ";": 0, "\t": 0 };
  for (const ch of text) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (ch === "\n" || ch === "\r")) break;
    else if (!inQuotes && (ch === "," || ch === ";" || ch === "\t")) counts[ch]++;
  }
  if (counts["\t"] > 0) return "\t";
  return counts[";"] > counts[","] ? ";" : ",";
}

/** All records of the text (header included), every cell a string; or why it can't be read. */
export function parseRecords(
  input: string,
  delimiter: Delimiter,
): { ok: true; records: string[][] } | { ok: false; problem: "unclosed_quote" } {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const records: string[][] = [];
  let record: string[] = [];
  let cell = "";
  let inQuotes = false;
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === "" && !quoted) {
      inQuotes = true;
      quoted = true;
    } else if (ch === delimiter) {
      record.push(cell);
      cell = "";
      quoted = false;
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      record.push(cell);
      records.push(record);
      record = [];
      cell = "";
      quoted = false;
    } else cell += ch;
  }
  if (inQuotes) return { ok: false, problem: "unclosed_quote" };
  if (cell !== "" || quoted || record.length) {
    record.push(cell);
    records.push(record);
  }
  // Blank lines (a trailing newline, an empty line between rows) aren't rows.
  return { ok: true, records: records.filter((r) => r.some((c) => c.trim() !== "")) };
}

/**
 * A sheet's text as a header and rows. Header names are trimmed; rows are padded or cut to the header's width (a
 * missing trailing cell reads as blank, the same as Excel leaving it out).
 */
export function parseTable(text: string): { ok: true; table: Table } | { ok: false; problem: TableProblem } {
  if (!text.trim()) return { ok: false, problem: "empty" };
  const delimiter = detectDelimiter(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  const parsed = parseRecords(text, delimiter);
  if (!parsed.ok) return parsed;
  const [first, ...rest] = parsed.records;
  if (!first) return { ok: false, problem: "empty" };
  const header = first.map((h) => h.trim());
  if (header.some((h) => h === "")) return { ok: false, problem: "empty_column" };
  const seen = new Set<string>();
  for (const h of header) {
    if (seen.has(h.toLowerCase())) return { ok: false, problem: "duplicate_column" };
    seen.add(h.toLowerCase());
  }
  if (!rest.length) return { ok: false, problem: "no_rows" };
  const rows = rest.map((r) => header.map((_, i) => r[i] ?? ""));
  return { ok: true, table: { header, rows, delimiter } };
}
