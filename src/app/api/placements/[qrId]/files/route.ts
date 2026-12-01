import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/server/auth";
import { reportFailure, requestIdOf } from "@/server/monitoring";
import { getQrCode } from "@/server/qr/repository";
import { prepare } from "@/server/placements/service";

export const maxDuration = 60;

/**
 * HEY-210 POST /api/placements/<qrId>/files: prepares the placements ZIP. Files already rendered for the current
 * layouts are kept; missing, failed or outdated ones are rendered now. Answers every file's state (ready / failed), so
 * the page shows what is in the ZIP and what to retry. A retry is the same request.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/placements/[qrId]/files">) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const { qrId } = await ctx.params;
  if (!(await getQrCode(session.user.id, qrId)))
    return NextResponse.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  try {
    const files = await prepare(session.user.id, qrId);
    return NextResponse.json({ files }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    reportFailure(error, {
      operation: "placements.prepare",
      severity: "high",
      route: "/api/placements/[qrId]/files",
      correlationId: requestIdOf(request.headers),
    });
    return NextResponse.json({ error: "failed" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
