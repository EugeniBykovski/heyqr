/*
 * HEY-213: the batch ZIP's manifest.csv, one line per launched row (failed rows too), so a print shop can match every
 * file to its spreadsheet row. Every field is quoted and kept exactly as generated: the payload column is what the code
 * holds, byte for byte, and "000124" stays "000124".
 */

export type ManifestRow = { id: string; payload: string; filename: string; verification: string };

const field = (v: string) => `"${v.replace(/"/g, '""')}"`;

export function manifestCsv(rows: ManifestRow[]): string {
  const lines = [["id", "payload", "filename", "verification"], ...rows.map((r) => [r.id, r.payload, r.filename, r.verification])];
  // UTF-8 with a byte-order mark and CRLF, so Excel opens it with accents intact.
  return `﻿${lines.map((l) => l.map(field).join(",")).join("\r\n")}\r\n`;
}
