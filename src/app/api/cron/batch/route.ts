import { NextResponse, type NextRequest } from "next/server";
import { cronAuthorized } from "@/server/cron-auth";
import { runBatchWorker } from "@/server/batch/worker";
import { reportFailure, requestIdOf } from "@/server/monitoring";

// One run works for up to ~4 minutes (server/batch/worker.ts WORKER_BUDGET_MS), then finishes ready jobs.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * HEY-213 GET /api/cron/batch: Batch Studio's scheduled worker run (vercel.json, every minute). It continues batches
 * whose launch-time run ended, and picks up rows whose worker stopped (their lease ran out). Answers counts only.
 */
export async function GET(request: NextRequest) {
  if (!cronAuthorized(request.headers.get("authorization")))
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  try {
    const summary = await runBatchWorker();
    return NextResponse.json(summary, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    reportFailure(error, {
      operation: "batch.worker",
      severity: "high",
      route: "/api/cron/batch",
      correlationId: requestIdOf(request.headers),
    });
    return NextResponse.json({ error: "failed" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
