import "server-only";
import { zipEntryNamer } from "../qr/zip";
import { PNG_DEFAULTS } from "@heyqr/qr-core";
import { canDownload } from "../billing/entitlements";
import { db } from "../db";
import { newId, newShortCode } from "../db/ids";
import { downloadFileName, encodedValue, renderExport } from "../qr/export";
import { getQrCode } from "../qr/repository";
import { createPlacements, placementsOf, prepareFiles, readyFiles, type ExportFormat } from "./placements";

/*
 * HEY-210: placements as the routes use them. Every read and file is the signed-in owner's (getQrCode is owner-scoped);
 * every file comes from the paid export's renderer (renderExport) under the same download entitlement, drawn with the
 * placement's own short link.
 */

/** Thrown when a file can't be made: not downloadable now, the layout gone, or its scan check failed. */
export class PlacementFileError extends Error {
  constructor(public readonly code: "not_downloadable" | "missing" | "scan_check") {
    super(code);
    this.name = `PlacementFile_${code}`;
  }
}

export const create = (userId: string, sourceQrCodeId: string, names: string[], idempotencyKey: string) =>
  createPlacements(db, { userId, sourceQrCodeId, names, idempotencyKey }, { newId, newShortCode });

/** Renders one placement file: its layout with its own short link, at the export defaults (300 dpi print, 2× screen). */
export async function renderPlacementFile(
  userId: string,
  file: { qrCodeId: string; layoutId: string; format: ExportFormat },
  label: string,
) {
  const qr = await getQrCode(userId, file.qrCodeId);
  if (!qr) throw new PlacementFileError("missing");
  if (!(await canDownload(userId, qr))) throw new PlacementFileError("not_downloadable");
  const layout = qr.layouts.find((l) => l.id === file.layoutId);
  if (!layout) throw new PlacementFileError("missing");
  const L = layout.design.layout;
  const out = await renderExport(
    L,
    encodedValue(qr),
    file.format,
    L.unit === "mm" ? { dpi: PNG_DEFAULTS.dpi } : { scale: PNG_DEFAULTS.scale },
  );
  if (!out.scan.ok) throw new PlacementFileError("scan_check");
  const name = downloadFileName(qr.layouts.length > 1 ? `${label} ${layout.name}` : label, file.format).name;
  return { name, data: Buffer.from(out.body) };
}

export async function prepare(userId: string, sourceQrCodeId: string) {
  const list = await placementsOf(db, userId, sourceQrCodeId);
  const labelOf = (id: string) => list.find((p) => p.qrCodeId === id)?.name ?? "placement";
  return prepareFiles(db, userId, sourceQrCodeId, (f) => renderPlacementFile(userId, f, labelOf(f.qrCodeId)), newId);
}

/** The ready files with unique names inside the ZIP (two labels can share a slug: "Table 1" and "table-1"). */
export async function zipEntries(userId: string, sourceQrCodeId: string) {
  const files = await readyFiles(db, userId, sourceQrCodeId);
  // Plain ASCII and unique after normalization (zipEntryNamer), like every HeyQR ZIP.
  const entryName = zipEntryNamer();
  return files.map((f) => {
    const dot = f.name.lastIndexOf(".");
    return {
      name: entryName(dot > 0 ? f.name.slice(0, dot) : f.name, dot > 0 ? f.name.slice(dot + 1) : "bin"),
      data: new Uint8Array(f.data),
    };
  });
}
