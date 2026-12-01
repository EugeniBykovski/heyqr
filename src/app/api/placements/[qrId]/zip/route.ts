import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/server/auth";
import { downloadFileName } from "@/server/qr/export";
import { getQrCode } from "@/server/qr/repository";
import { zipFiles } from "@/server/qr/zip";
import { zipEntries } from "@/server/placements/service";

/**
 * HEY-210 GET /api/placements/<qrId>/zip: the placements' ready files in one ZIP (PNG and SVG of every layout, each
 * drawn with its placement's short link). After a partial failure it holds the files that are ready; nothing is
 * rendered here (POST …/files prepares them).
 */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/placements/[qrId]/zip">) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { qrId } = await ctx.params;
  const source = await getQrCode(session.user.id, qrId);
  if (!source) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const files = await zipEntries(session.user.id, qrId);
  if (!files.length) return NextResponse.json({ error: "nothing_ready" }, { status: 409 });
  return new NextResponse(new Uint8Array(zipFiles(files)), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": downloadFileName(`${source.name} placements`, "zip").header,
      "Cache-Control": "private, no-store",
    },
  });
}
