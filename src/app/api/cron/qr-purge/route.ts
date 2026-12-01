import { NextResponse, type NextRequest } from "next/server";
import { cronAuthorized } from "@/server/cron-auth";
import { db } from "@/server/db";
import { reportFailure, requestIdOf } from "@/server/monitoring";
import { runQrPurge } from "@/server/qr/purge-qr";
import { logoStore } from "@/server/storage/s3";

// One run purges bounded batches for up to ~40 s (server/qr/purge-qr.ts), then works the storage removal queue.
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/**
 * GET /api/cron/qr-purge: permanent cleanup of codes deleted more than the Undo window (and a grace hour) ago
 * (vercel.json, every 15 minutes). Safe to rerun. Answers counts only, never ids or names.
 */
export async function GET(request: NextRequest) {
  if (!cronAuthorized(request.headers.get("authorization")))
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  try {
    const summary = await runQrPurge(db, logoStore());
    return NextResponse.json(summary, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    reportFailure(error, {
      operation: "qr.purge",
      severity: "high",
      route: "/api/cron/qr-purge",
      correlationId: requestIdOf(request.headers),
    });
    return NextResponse.json({ error: "failed" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
