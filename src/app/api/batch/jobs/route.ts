import { after, NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/server/auth";
import { launch } from "@/server/batch/service";
import { runBatchWorker } from "@/server/batch/worker";
import { reportFailure, requestIdOf } from "@/server/monitoring";

// The first worker run starts right after the response (after()), within this route's duration.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

/**
 * HEY-213 POST /api/batch/jobs: launches a batch for the signed-in owner. The body carries the template revision the
 * owner reviewed, the format, the mapped columns and rows, and an idempotency key (the same key returns the same job).
 * Every row is checked again here; the job and its rows are stored before any processing starts.
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: noStore });
  const body: unknown = await request.json().catch(() => null);
  try {
    const result = await launch(session.user.id, body);
    if (!result.ok) return NextResponse.json({ error: result.error, detail: result.detail }, { status: result.status, headers: noStore });
    after(() =>
      runBatchWorker().catch((error: unknown) =>
        reportFailure(error, {
          operation: "batch.worker",
          severity: "high",
          route: "/api/batch/jobs",
          correlationId: requestIdOf(request.headers),
        }),
      ),
    );
    return NextResponse.json({ jobId: result.jobId, created: result.created }, { status: result.created ? 201 : 200, headers: noStore });
  } catch (error) {
    reportFailure(error, {
      operation: "batch.launch",
      severity: "high",
      route: "/api/batch/jobs",
      correlationId: requestIdOf(request.headers),
    });
    return NextResponse.json({ error: "failed" }, { status: 500, headers: noStore });
  }
}
