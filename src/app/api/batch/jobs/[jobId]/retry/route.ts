import { after, NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/server/auth";
import { db } from "@/server/db";
import { retryFailed } from "@/server/batch/jobs";
import { runBatchWorker } from "@/server/batch/worker";
import { reportFailure, requestIdOf } from "@/server/monitoring";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * HEY-213 POST /api/batch/jobs/[jobId]/retry: renders only the failed rows again, with the input and template revision
 * stored at launch; verified rows and their files stay as they are. A repeated request while the retry runs (or once
 * the batch is complete) starts nothing new.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/batch/jobs/[jobId]/retry">) {
  const { jobId } = await ctx.params;
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const result = await retryFailed(db, session.user.id, jobId);
  if (!result) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (result.started)
    after(() =>
      runBatchWorker().catch((error: unknown) =>
        reportFailure(error, {
          operation: "batch.worker",
          severity: "high",
          route: "/api/batch/jobs/[jobId]/retry",
          correlationId: requestIdOf(request.headers),
        }),
      ),
    );
  return NextResponse.json(
    { started: result.started, rows: result.started ? result.rows : 0, status: result.job.status },
    { headers: { "Cache-Control": "no-store" } },
  );
}
