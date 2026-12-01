import "server-only";
import type { BatchJobView } from "@/entities/batch";
import { db } from "../db";
import { asc, eq } from "drizzle-orm";
import * as schema from "../db/schema";
import { jobOf, rowsWithStatus } from "./jobs";

/** HEY-213: what the batch page shows and polls: live counts, the round, the ZIP and the failed rows with reasons. */
export async function jobStatus(userId: string, jobId: string): Promise<BatchJobView | null> {
  const found = await jobOf(db, userId, jobId);
  if (!found) return null;
  const { job, template, revision, counts } = found;
  const failures = job.status === "partial" || counts.failed ? await rowsWithStatus(db, userId, jobId, "failed", 100) : [];
  const first = await db.query.batchRow.findMany({
    where: eq(schema.batchRow.jobId, job.id),
    orderBy: [asc(schema.batchRow.position)],
    limit: 3,
  });
  const manifestRows = [...first, ...failures.filter((f) => !first.some((r) => r.id === f.id))].map((r) => ({
    id: r.itemId,
    payload: r.payload,
    filename: r.filename,
    status: r.status === "verified" ? ("verified" as const) : r.status === "failed" ? ("failed" as const) : ("pending" as const),
    round: r.round,
    error: r.error,
  }));
  return {
    id: job.id,
    number: job.number,
    status: job.status,
    format: job.format,
    sourceName: job.sourceName,
    total: job.total,
    skipped: job.skipped,
    processed: counts.verified + counts.failed,
    verified: counts.verified,
    failed: counts.failed,
    retries: job.retries,
    template: { id: template.id, name: template.name, revision: revision.revision, latest: template.revision },
    zip: job.zipKey && job.status !== "running" ? { name: job.zipName, files: job.zipFiles, partial: job.zipPartial } : null,
    failures: failures.map((r) => ({ id: r.itemId, sheetRow: r.sheetRow, error: r.error })),
    manifest: manifestRows,
    createdAt: job.createdAt.toISOString(),
    finishedAt: job.finishedAt?.toISOString() ?? null,
  };
}
