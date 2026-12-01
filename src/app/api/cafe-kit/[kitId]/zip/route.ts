import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/server/auth";
import { canDownloadPrintPack } from "@/server/billing/entitlements";
import { kitLayouts, kitOf } from "@/server/cafe-kit/kit";
import { db } from "@/server/db";
import { reportAndRethrow, requestIdOf } from "@/server/monitoring";
import { printFileBody, specSheet } from "@/server/print/files";
import { loadPrint } from "@/server/print/load";
import { printSpecSheets } from "@/server/print/print";
import { downloadFileName, renderExport } from "@/server/qr/export";
import { deliverPaidFile } from "@/server/qr/paid-delivery";
import { getQrCode } from "@/server/qr/repository";
import { zipFiles } from "@/server/qr/zip";

export const maxDuration = 60;

/** File names inside the ZIP in plain ASCII ("little-fern-cafe-…"): older unzip tools at print shops can't create UTF-8 names. */
const entryName = (base: string, ext: string) =>
  downloadFileName(base, ext)
    .name.normalize("NFKD")
    .replace(/[^\x20-\x7e]/g, "")
    .replace(/-+/g, "-");

/**
 * HEY-211 Café Kit "Download all · ZIP" (design HEY-211 · 11 and 14, Handoff §2): the kit's ten files in one ZIP — the
 * print PDF (bleed and crop marks) and editable SVG of each piece, each piece's PNG at 300 dpi, and one specifications
 * sheet for all three. The same renderers, default print settings and entitlement as Print Preview's files and Export
 * (the code unlocked and its Print Pack bought); downloading again never charges or uses an allowance.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/cafe-kit/[kitId]/zip">) {
  const { kitId } = await ctx.params;
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const failed = (operation: string) =>
    reportAndRethrow({ operation, severity: "high", route: "/api/cafe-kit/[kitId]/zip", correlationId: requestIdOf(request.headers) });
  const userId = session.user.id;
  const kit = await kitOf(db, userId, kitId).catch(failed("export.authorize"));
  const qr = kit?.qrCodeId ? await getQrCode(userId, kit.qrCodeId).catch(failed("export.authorize")) : undefined;
  if (!kit || !qr) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!(await canDownloadPrintPack(userId, qr).catch(failed("export.authorize"))))
    return NextResponse.json({ error: "payment_required" }, { status: 402 });
  const pieces = (await kitLayouts(db, qr.id)).map((l) => qr.layouts.find((x) => x.id === l.id)).filter((l) => l !== undefined);
  if (pieces.length !== 3) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const locale = request.nextUrl.searchParams.get("locale") ?? undefined;

  return deliverPaidFile(
    request,
    {
      userId,
      qrCodeId: qr.id,
      scope: `cafe-kit-${kit.id}`,
      revision: pieces.reduce((latest, l) => (l.updatedAt > latest ? l.updatedAt : latest), new Date(0)).toISOString(),
      kind: "cafe-kit",
      ext: "zip",
      facts: {
        layouts: pieces.map((l) => [l.id, l.updatedAt.toISOString(), l.name]),
        name: qr.name,
        short: qr.shortCode,
        locale,
        files: 2,
      },
    },
    async () => {
      const files: { name: string; data: Uint8Array }[] = [];
      const sheets: Awaited<ReturnType<typeof specSheet>>[] = [];
      const pages: Parameters<typeof printSpecSheets>[0] = [];
      for (const l of pieces) {
        const loaded = await loadPrint(userId, l.id, {});
        if (!loaded.ok || !loaded.ctx.unlocked) return NextResponse.json({ error: "payment_required" }, { status: 402 });
        if (!loaded.ctx.page.scanOk) return NextResponse.json({ error: "scan_check_failed" }, { status: 422 });
        const input = { ...loaded.ctx, locale };
        for (const kind of ["pdf", "svg"] as const) {
          const f = await printFileBody(kind, input);
          files.push({ name: entryName(f.base, f.ext), data: new Uint8Array(f.body) });
        }
        const png = await renderExport(l.design.layout, loaded.ctx.value, "png", { dpi: 300 });
        if (!png.scan.ok) return NextResponse.json({ error: "scan_check_failed" }, { status: 422 });
        files.push({ name: entryName(`${qr.name} ${l.name} 300dpi`, "png"), data: new Uint8Array(png.body) });
        const sheet = await specSheet(input);
        sheets.push(sheet);
        pages.push({ page: loaded.ctx.page, meta: sheet.meta });
      }
      const labels = sheets[0]?.labels;
      if (!labels) return NextResponse.json({ error: "not_found" }, { status: 404 });
      files.push({ name: entryName(`${qr.name} print specifications`, "pdf"), data: new Uint8Array(await printSpecSheets(pages, labels)) });
      return new NextResponse(new Uint8Array(zipFiles(files)), {
        headers: {
          "Content-Type": "application/zip",
          "Content-Disposition": downloadFileName(`${qr.name} Cafe Kit`, "zip").header,
          "Cache-Control": "private, no-store",
        },
      });
    },
  ).catch(failed("export.deliver"));
}
