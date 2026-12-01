import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/env";
import { appEnv } from "@/server/config";
import { reportFailure, requestIdOf } from "@/server/monitoring";
import { runLinkMonitor } from "@/server/monitor/run";

// One run checks due destinations for up to ~45 s (server/monitor/run.ts BUDGET_MS) and then sends queued alerts.
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const authorized = (header: string | null) => {
  const secret = env.CRON_SECRET;
  // No secret: only a local development server runs the job on request (production requires CRON_SECRET).
  if (!secret) return appEnv === "dev" && !process.env.VERCEL;
  const want = Buffer.from(`Bearer ${secret}`);
  const got = Buffer.from(header ?? "");
  return got.length === want.length && timingSafeEqual(got, want);
};

/**
 * HEY-209 GET /api/cron/link-monitor: the destination monitor's scheduled run (vercel.json, every 5 minutes). Vercel
 * Cron sends "Authorization: Bearer <CRON_SECRET>". Answers counts only, never destinations or addresses.
 */
export async function GET(request: NextRequest) {
  if (!authorized(request.headers.get("authorization")))
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  try {
    const summary = await runLinkMonitor();
    return NextResponse.json(summary, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    reportFailure(error, {
      operation: "monitor.run",
      severity: "high",
      route: "/api/cron/link-monitor",
      correlationId: requestIdOf(request.headers),
    });
    return NextResponse.json({ error: "failed" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
