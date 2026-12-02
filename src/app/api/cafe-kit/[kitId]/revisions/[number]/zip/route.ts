import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/server/auth";
import { canDownloadPrintPack } from "@/server/billing/entitlements";
import { kitOf } from "@/server/cafe-kit/kit";
import { kitRevision } from "@/server/cafe-kit/revisions";
import { reprintLinks, revisionZip } from "@/server/cafe-kit/seasonal";
import { db } from "@/server/db";
import { reportAndRethrow, requestIdOf } from "@/server/monitoring";
import { deliverPaidFile } from "@/server/qr/paid-delivery";
import { getQrCode } from "@/server/qr/repository";

export const maxDuration = 60;

/**
 * HEY-218 GET /api/cafe-kit/<kit>/revisions/<n>/zip: one saved revision's files (design HEY-218 · 2 "Files"), drawn from
 * that revision's designs with the kit's code and each placement's own link. The kit owner's only, under the code's
 * Print Pack (the existing entitlement: every layout of the code). Each revision is stored under its own key
 * (paid/<user>/<code>/cafe-kit-<kit>-rev/<revision id>/…), written once when missing, so a retry or a repeated
 * download never re-renders over another revision's files and never charges or uses an allowance.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/cafe-kit/[kitId]/revisions/[number]/zip">) {
  const { kitId, number } = await ctx.params;
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const failed = (operation: string) =>
    reportAndRethrow({
      operation,
      severity: "high",
      route: "/api/cafe-kit/[kitId]/revisions/[number]/zip",
      correlationId: requestIdOf(request.headers),
    });
  const userId = session.user.id;
  const kit = await kitOf(db, userId, kitId).catch(failed("export.authorize"));
  const qr = kit?.qrCodeId ? await getQrCode(userId, kit.qrCodeId).catch(failed("export.authorize")) : undefined;
  const revision =
    kit && /^\d{1,6}$/.test(number) ? await kitRevision(db, userId, kit.id, Number(number)).catch(failed("export.authorize")) : null;
  if (!kit || !qr || !revision) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!(await canDownloadPrintPack(userId, qr).catch(failed("export.authorize"))))
    return NextResponse.json({ error: "payment_required" }, { status: 402 });
  const locale = request.nextUrl.searchParams.get("locale") ?? undefined;
  const links = await reprintLinks(userId, qr).catch(failed("export.authorize"));

  return deliverPaidFile(
    request,
    {
      userId,
      qrCodeId: qr.id,
      scope: `cafe-kit-${kit.id}-rev`,
      revision: revision.id,
      kind: "cafe-kit",
      ext: "zip",
      facts: { number: revision.number, links: links.map((l) => [l.qrCodeId, l.value, l.name]), name: qr.name, locale },
    },
    async () => {
      const zip = await revisionZip(userId, kit.id, revision, locale);
      if (!zip.ok)
        return NextResponse.json(
          { error: zip.status === 402 ? "payment_required" : zip.status === 422 ? "scan_check_failed" : "not_found" },
          { status: zip.status },
        );
      return new NextResponse(zip.body, {
        headers: { "Content-Type": "application/zip", "Content-Disposition": zip.name, "Cache-Control": "private, no-store" },
      });
    },
  ).catch(failed("export.deliver"));
}
