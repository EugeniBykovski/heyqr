import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/server/auth";
import { jobStatus } from "@/server/batch/status";

export const dynamic = "force-dynamic";

/** HEY-213 GET /api/batch/jobs/[jobId]: the owner's batch with live counts (polled by the batch page). */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/batch/jobs/[jobId]">) {
  const { jobId } = await ctx.params;
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const status = await jobStatus(session.user.id, jobId);
  if (!status) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json(status, { headers: { "Cache-Control": "no-store" } });
}
