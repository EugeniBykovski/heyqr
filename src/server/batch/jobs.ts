import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { LayoutRecordDesign } from "../../entities/qr/model/design-schema";
import * as schema from "../db/schema";

/*
 * HEY-213 Batch Studio persistence (plain module: the PostgreSQL tests run it). Every function takes the owner's id and
 * reads or writes that account's rows only; another account's template or job is "not found".
 *
 * - Templates: each save is a new immutable revision (template.revision is the latest number).
 * - Launch: one transaction writes the job and all its rows before any processing; the owner's idempotency key makes
 *   the same request return the same job.
 * - Rows: claimed with FOR UPDATE SKIP LOCKED and a lease token (the HEY-209 monitor's pattern). A result is written
 *   only by the lease holder, so a repeated or overlapping worker run never records a row twice; a lease that ran out
 *   (a worker that died) is claimed again, up to MAX_ATTEMPTS.
 * - Finishing: when a job has no pending or processing rows, one worker claims the finish (its own lease), builds the
 *   ZIP and records the counts.
 * - Retry: only a partial job, only its failed rows, with the input and revision stored at launch.
 */
type Db = NodePgDatabase<typeof schema>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export const ROW_LEASE_SECONDS = 120;
export const FINISH_LEASE_SECONDS = 300;
/** A row whose worker died this many times is failed (worker_interrupted) instead of claimed again. */
export const MAX_ATTEMPTS = 3;
const INSERT_CHUNK = 500;

export type Patterns = schema.BatchPatternsRecord;

/* ───────────── Templates ───────────── */

export type TemplateInput = { name: string; design: LayoutRecordDesign; patterns: Patterns; pngDpi?: number };
/** Stores the design's uploaded logos in private storage inside the save's transaction (HEY-83); null refuses the save. */
export type PrepareDesign = (tx: Tx, design: LayoutRecordDesign) => Promise<LayoutRecordDesign | null>;

export async function createTemplate(db: Db, userId: string, input: TemplateInput, newId: () => string, prepare?: PrepareDesign) {
  return db.transaction(async (tx) => {
    const design = prepare ? await prepare(tx, input.design) : input.design;
    if (!design) return null;
    const id = newId();
    await tx.insert(schema.batchTemplate).values({ id, userId, name: input.name.trim(), revision: 1 });
    const revisionId = newId();
    await tx.insert(schema.batchTemplateRevision).values({
      id: revisionId,
      templateId: id,
      userId,
      revision: 1,
      design,
      patterns: input.patterns,
      pngDpi: input.pngDpi ?? 300,
    });
    return { templateId: id, revision: 1, revisionId };
  });
}

/** A new revision of the owner's template (earlier revisions and the jobs that used them are untouched). */
export async function reviseTemplate(
  db: Db,
  userId: string,
  templateId: string,
  input: TemplateInput,
  newId: () => string,
  prepare?: PrepareDesign,
) {
  return db.transaction(async (tx) => {
    const [t] = await tx
      .select()
      .from(schema.batchTemplate)
      .where(and(eq(schema.batchTemplate.id, templateId), eq(schema.batchTemplate.userId, userId)))
      .for("update");
    if (!t) return null;
    const design = prepare ? await prepare(tx, input.design) : input.design;
    if (!design) return null;
    const revision = t.revision + 1;
    const revisionId = newId();
    await tx.insert(schema.batchTemplateRevision).values({
      id: revisionId,
      templateId,
      userId,
      revision,
      design,
      patterns: input.patterns,
      pngDpi: input.pngDpi ?? 300,
    });
    await tx
      .update(schema.batchTemplate)
      .set({ revision, name: input.name.trim(), updatedAt: new Date() })
      .where(eq(schema.batchTemplate.id, templateId));
    return { templateId, revision, revisionId };
  });
}

export type TemplateSummary = {
  id: string;
  name: string;
  revision: number;
  revisionId: string;
  updatedAt: Date;
  design: LayoutRecordDesign;
  patterns: Patterns;
  pngDpi: number;
  runs: number;
};

/** The owner's templates, newest first, each with its latest revision and how many batches used it. */
export async function listTemplates(db: Db, userId: string): Promise<TemplateSummary[]> {
  const rows = await db
    .select({ t: schema.batchTemplate, r: schema.batchTemplateRevision })
    .from(schema.batchTemplate)
    .innerJoin(
      schema.batchTemplateRevision,
      and(
        eq(schema.batchTemplateRevision.templateId, schema.batchTemplate.id),
        eq(schema.batchTemplateRevision.revision, schema.batchTemplate.revision),
      ),
    )
    .where(eq(schema.batchTemplate.userId, userId))
    .orderBy(desc(schema.batchTemplate.updatedAt));
  if (!rows.length) return [];
  const runs = await db
    .select({ templateId: schema.batchJob.templateId, n: count() })
    .from(schema.batchJob)
    .where(eq(schema.batchJob.userId, userId))
    .groupBy(schema.batchJob.templateId);
  return rows.map(({ t, r }) => ({
    id: t.id,
    name: t.name,
    revision: t.revision,
    revisionId: r.id,
    updatedAt: t.updatedAt,
    design: r.design,
    patterns: r.patterns,
    pngDpi: r.pngDpi,
    runs: runs.find((x) => x.templateId === t.id)?.n ?? 0,
  }));
}

/** One of the owner's template revisions (the latest when `revision` is left out). */
export async function templateRevision(db: Db, userId: string, templateId: string, revision?: number) {
  const t = await db.query.batchTemplate.findFirst({
    where: and(eq(schema.batchTemplate.id, templateId), eq(schema.batchTemplate.userId, userId)),
  });
  if (!t) return null;
  const r = await db.query.batchTemplateRevision.findFirst({
    where: and(eq(schema.batchTemplateRevision.templateId, templateId), eq(schema.batchTemplateRevision.revision, revision ?? t.revision)),
  });
  return r ? { template: t, revision: r } : null;
}

/* ───────────── Launch ───────────── */

export type LaunchRow = {
  sheetRow: number;
  id: string;
  values: Record<string, string>;
  payload: string;
  caption: string;
  filename: string;
};

export type LaunchInput = {
  templateId: string;
  revisionId: string;
  format: "svg" | "png";
  idempotencyKey: string;
  sourceName: string;
  skipped: number;
  rows: LaunchRow[];
};

/**
 * Writes the job and every row (all pending) in one transaction, before anything is processed. The same idempotency key
 * returns the existing job (`created: false`), whatever the second request carried. The revision must be one of this
 * owner's revisions of this template.
 */
export async function launchJob(db: Db, userId: string, input: LaunchInput, newId: () => string) {
  return db.transaction(async (tx) => {
    // One launch at a time per account: the job number and the idempotency check can't race.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`batch:${userId}`}))`);
    const existing = await tx.query.batchJob.findFirst({
      where: and(eq(schema.batchJob.userId, userId), eq(schema.batchJob.idempotencyKey, input.idempotencyKey)),
    });
    if (existing) return { ok: true as const, created: false, job: existing };
    const rev = await tx.query.batchTemplateRevision.findFirst({
      where: and(
        eq(schema.batchTemplateRevision.id, input.revisionId),
        eq(schema.batchTemplateRevision.templateId, input.templateId),
        eq(schema.batchTemplateRevision.userId, userId),
      ),
    });
    if (!rev) return { ok: false as const, error: "not_found" as const };
    const [last] = await tx
      .select({ n: sql<number>`coalesce(max(${schema.batchJob.number}), 1000)` })
      .from(schema.batchJob)
      .where(eq(schema.batchJob.userId, userId));
    const id = newId();
    const [job] = await tx
      .insert(schema.batchJob)
      .values({
        id,
        userId,
        number: Number(last?.n ?? 1000) + 1,
        templateId: input.templateId,
        revisionId: input.revisionId,
        format: input.format,
        idempotencyKey: input.idempotencyKey,
        sourceName: input.sourceName.slice(0, 120),
        total: input.rows.length,
        skipped: input.skipped,
      })
      .returning();
    await tx.update(schema.batchTemplate).set({ updatedAt: new Date() }).where(eq(schema.batchTemplate.id, input.templateId));
    for (let i = 0; i < input.rows.length; i += INSERT_CHUNK)
      await tx.insert(schema.batchRow).values(
        input.rows.slice(i, i + INSERT_CHUNK).map((r, j) => ({
          id: newId(),
          jobId: id,
          position: i + j,
          sheetRow: r.sheetRow,
          itemId: r.id,
          values: r.values,
          payload: r.payload,
          caption: r.caption,
          filename: r.filename,
        })),
      );
    if (!job) throw new Error("batch_job_insert");
    return { ok: true as const, created: true, job };
  });
}

/* ───────────── Worker: rows ───────────── */

export type RowClaim = {
  rowId: string;
  jobId: string;
  userId: string;
  revisionId: string;
  format: "svg" | "png";
  position: number;
  payload: string;
  caption: string;
  filename: string;
  attempts: number;
  round: number;
  token: string;
};

/**
 * Claims up to `limit` rows to process: pending rows of running jobs, and rows whose lease ran out (their worker
 * stopped). Oldest jobs first, rows in order. Rows held by a live lease are skipped, so workers never share a row.
 */
export async function claimRows(db: Db, limit: number, token: string, leaseSeconds = ROW_LEASE_SECONDS): Promise<RowClaim[]> {
  const res = await db.execute<{
    id: string;
    job_id: string;
    user_id: string;
    revision_id: string;
    format: "svg" | "png";
    position: number;
    payload: string;
    caption: string;
    filename: string;
    attempts: number;
    retries: number;
  }>(sql`
    with due as (
      select r.id from batch_row r join batch_job j on j.id = r.job_id
      where j.status = 'running'
        and (r.status = 'pending' or (r.status = 'processing' and r.lease_until < now()))
      order by j.created_at, r.position
      limit ${limit}
      for update of r skip locked
    )
    update batch_row r set status = 'processing', lease_token = ${token},
      lease_until = now() + make_interval(secs => ${leaseSeconds}), attempts = r.attempts + 1, updated_at = now()
    from due, batch_job j
    where r.id = due.id and j.id = r.job_id
    returning r.id, r.job_id, j.user_id, j.revision_id, j.format, r.position, r.payload, r.caption, r.filename, r.attempts, j.retries`);
  return res.rows.map((r) => ({
    rowId: r.id,
    jobId: r.job_id,
    userId: r.user_id,
    revisionId: r.revision_id,
    format: r.format,
    position: Number(r.position),
    payload: r.payload,
    caption: r.caption,
    filename: r.filename,
    attempts: Number(r.attempts),
    round: Number(r.retries),
    token,
  }));
}

export type RowResult =
  { status: "verified"; fileKey: string; bytes: number; decoded: string } | { status: "failed"; error: string; decoded?: string | null };

/** Records a row's result, only while `claim` still holds its lease. Returns whether it was applied. */
export async function completeRow(db: Db | Tx, claim: Pick<RowClaim, "rowId" | "token" | "round">, result: RowResult): Promise<boolean> {
  const set =
    result.status === "verified"
      ? {
          status: "verified" as const,
          fileKey: result.fileKey,
          bytes: result.bytes,
          decoded: result.decoded,
          error: null,
          round: claim.round,
        }
      : { status: "failed" as const, error: result.error, decoded: result.decoded ?? null };
  const updated = await db
    .update(schema.batchRow)
    .set({ ...set, leaseToken: null, leaseUntil: null, updatedAt: new Date() })
    .where(and(eq(schema.batchRow.id, claim.rowId), eq(schema.batchRow.leaseToken, claim.token), eq(schema.batchRow.status, "processing")))
    .returning({ id: schema.batchRow.id });
  return updated.length === 1;
}

/* ───────────── Worker: finishing ───────────── */

export type FinishClaim = { job: typeof schema.batchJob.$inferSelect; token: string };

/** Claims running jobs that have no pending or processing rows left, to count them and build their ZIP. */
export async function claimFinishes(db: Db, token: string, limit = 2): Promise<FinishClaim[]> {
  const res = await db.execute<{ id: string }>(sql`
    with done as (
      select j.id from batch_job j
      where j.status = 'running' and (j.finish_until is null or j.finish_until < now())
        and not exists (select 1 from batch_row r where r.job_id = j.id and r.status in ('pending', 'processing'))
      order by j.created_at
      limit ${limit}
      for update of j skip locked
    )
    update batch_job j set finish_token = ${token}, finish_until = now() + make_interval(secs => ${FINISH_LEASE_SECONDS})
    from done where j.id = done.id
    returning j.id`);
  if (!res.rows.length) return [];
  const jobs = await db.query.batchJob.findMany({
    where: inArray(
      schema.batchJob.id,
      res.rows.map((r) => r.id),
    ),
  });
  return jobs.map((job) => ({ job, token }));
}

/** Row counts of a job by status. */
export async function rowCounts(db: Db | Tx, jobId: string) {
  const rows = await db
    .select({ status: schema.batchRow.status, n: count() })
    .from(schema.batchRow)
    .where(eq(schema.batchRow.jobId, jobId))
    .groupBy(schema.batchRow.status);
  const of = (s: (typeof schema.batchRowStatus.enumValues)[number]) => rows.find((r) => r.status === s)?.n ?? 0;
  return { pending: of("pending"), processing: of("processing"), verified: of("verified"), failed: of("failed") };
}

/** Every row of a job in order (for the ZIP and its manifest). */
export const jobRowsAll = (db: Db, jobId: string) =>
  db.query.batchRow.findMany({ where: eq(schema.batchRow.jobId, jobId), orderBy: [asc(schema.batchRow.position)] });

/** Records a finished round: counts, status and the ZIP just stored. Only for the holder of the finish lease. */
export async function completeFinish(
  db: Db,
  claim: FinishClaim,
  zip: { key: string; name: string; files: number; partial: boolean },
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const c = await rowCounts(tx, claim.job.id);
    // A retry started meanwhile put rows back to pending: this round's result no longer applies.
    if (c.pending || c.processing) return false;
    const updated = await tx
      .update(schema.batchJob)
      .set({
        status: c.failed ? "partial" : "done",
        verified: c.verified,
        failed: c.failed,
        zipKey: zip.key,
        zipName: zip.name,
        zipFiles: zip.files,
        zipPartial: zip.partial,
        finishToken: null,
        finishUntil: null,
        finishedAt: new Date(),
      })
      .where(and(eq(schema.batchJob.id, claim.job.id), eq(schema.batchJob.finishToken, claim.token), eq(schema.batchJob.status, "running")))
      .returning({ id: schema.batchJob.id });
    return updated.length === 1;
  });
}

/** Fails rows whose worker died MAX_ATTEMPTS times (an expired lease claimed again too often). */
export async function failExhausted(db: Db, claims: RowClaim[]): Promise<RowClaim[]> {
  const live: RowClaim[] = [];
  for (const c of claims) {
    if (c.attempts > MAX_ATTEMPTS) await completeRow(db, c, { status: "failed", error: "worker_interrupted" });
    else live.push(c);
  }
  return live;
}

/* ───────────── Retry and reads ───────────── */

/**
 * Starts a retry round for a partial job: only its failed rows go back to pending; verified rows and their files stay.
 * Repeating the request while the round runs (or after the job is done) changes nothing and returns the job.
 */
export async function retryFailed(db: Db, userId: string, jobId: string) {
  return db.transaction(async (tx) => {
    const [job] = await tx
      .update(schema.batchJob)
      .set({ status: "running", retries: sql`${schema.batchJob.retries} + 1`, finishToken: null, finishUntil: null, finishedAt: null })
      .where(and(eq(schema.batchJob.id, jobId), eq(schema.batchJob.userId, userId), eq(schema.batchJob.status, "partial")))
      .returning();
    if (!job) {
      const current = await tx.query.batchJob.findFirst({ where: and(eq(schema.batchJob.id, jobId), eq(schema.batchJob.userId, userId)) });
      return current ? { started: false as const, job: current } : null;
    }
    const reset = await tx
      .update(schema.batchRow)
      .set({ status: "pending", error: null, decoded: null, attempts: 0, leaseToken: null, leaseUntil: null, updatedAt: new Date() })
      .where(and(eq(schema.batchRow.jobId, jobId), eq(schema.batchRow.status, "failed")))
      .returning({ id: schema.batchRow.id });
    return { started: true as const, job, rows: reset.length };
  });
}

/** One of the owner's jobs with live row counts, its template's name and revision. */
export async function jobOf(db: Db, userId: string, jobId: string) {
  const job = await db.query.batchJob.findFirst({ where: and(eq(schema.batchJob.id, jobId), eq(schema.batchJob.userId, userId)) });
  if (!job) return null;
  const [template, revision, counts] = await Promise.all([
    db.query.batchTemplate.findFirst({ where: eq(schema.batchTemplate.id, job.templateId) }),
    db.query.batchTemplateRevision.findFirst({ where: eq(schema.batchTemplateRevision.id, job.revisionId) }),
    rowCounts(db, job.id),
  ]);
  if (!template || !revision) return null;
  return { job, template, revision, counts };
}

/** The owner's jobs, newest first, with their template's name and revision number. */
export async function listJobs(db: Db, userId: string, limit = 50) {
  return db
    .select({
      job: schema.batchJob,
      templateName: schema.batchTemplate.name,
      revision: schema.batchTemplateRevision.revision,
    })
    .from(schema.batchJob)
    .innerJoin(schema.batchTemplate, eq(schema.batchTemplate.id, schema.batchJob.templateId))
    .innerJoin(schema.batchTemplateRevision, eq(schema.batchTemplateRevision.id, schema.batchJob.revisionId))
    .where(eq(schema.batchJob.userId, userId))
    .orderBy(desc(schema.batchJob.createdAt))
    .limit(limit);
}

/** A page of a job's rows with a given status (the failed list), in order. */
export async function rowsWithStatus(db: Db, userId: string, jobId: string, status: "failed" | "verified", limit = 100) {
  const job = await db.query.batchJob.findFirst({ where: and(eq(schema.batchJob.id, jobId), eq(schema.batchJob.userId, userId)) });
  if (!job) return [];
  return db.query.batchRow.findMany({
    where: and(eq(schema.batchRow.jobId, jobId), eq(schema.batchRow.status, status)),
    orderBy: [asc(schema.batchRow.position)],
    limit,
  });
}

/* ───────────── Removing ───────────── */

export type RemoveResult = { ok: true; keys: string[] } | { ok: false; error: "not_found" | "running" };

/** Storage keys of a job's files and ZIP (deleted by the caller once the rows are gone). */
async function storageKeys(db: Db | Tx, jobIds: string[]): Promise<string[]> {
  if (!jobIds.length) return [];
  const rows = await db.select({ key: schema.batchRow.fileKey }).from(schema.batchRow).where(inArray(schema.batchRow.jobId, jobIds));
  const jobs = await db.select({ zip: schema.batchJob.zipKey }).from(schema.batchJob).where(inArray(schema.batchJob.id, jobIds));
  return [...rows.map((r) => r.key), ...jobs.map((j) => j.zip)].filter((k): k is string => Boolean(k));
}

/**
 * Removes one of the owner's batches with its rows (and returns its storage keys to delete). A running batch can't be
 * removed: its worker would write files for rows that no longer exist.
 */
export async function removeJob(db: Db, userId: string, jobId: string): Promise<RemoveResult> {
  return db.transaction(async (tx) => {
    const [job] = await tx
      .select()
      .from(schema.batchJob)
      .where(and(eq(schema.batchJob.id, jobId), eq(schema.batchJob.userId, userId)))
      .for("update");
    if (!job) return { ok: false, error: "not_found" } as const;
    if (job.status === "running") return { ok: false, error: "running" } as const;
    const keys = await storageKeys(tx, [jobId]);
    await tx.delete(schema.batchJob).where(eq(schema.batchJob.id, jobId));
    return { ok: true, keys } as const;
  });
}

/** Removes one of the owner's templates with every revision and every batch made from it (none may be running). */
export async function removeTemplate(db: Db, userId: string, templateId: string): Promise<RemoveResult> {
  return db.transaction(async (tx) => {
    const [t] = await tx
      .select()
      .from(schema.batchTemplate)
      .where(and(eq(schema.batchTemplate.id, templateId), eq(schema.batchTemplate.userId, userId)))
      .for("update");
    if (!t) return { ok: false, error: "not_found" } as const;
    const jobs = await tx
      .select({ id: schema.batchJob.id, status: schema.batchJob.status })
      .from(schema.batchJob)
      .where(eq(schema.batchJob.templateId, templateId))
      .for("update");
    if (jobs.some((j) => j.status === "running")) return { ok: false, error: "running" } as const;
    const keys = await storageKeys(
      tx,
      jobs.map((j) => j.id),
    );
    // Jobs first (they point at the revisions with ON DELETE RESTRICT), then the template and its revisions.
    if (jobs.length) await tx.delete(schema.batchJob).where(eq(schema.batchJob.templateId, templateId));
    await tx.delete(schema.batchTemplate).where(eq(schema.batchTemplate.id, templateId));
    return { ok: true, keys } as const;
  });
}
