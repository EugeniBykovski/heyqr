/**
 * HEY-213 Batch Studio on real PostgreSQL: template revisions are immutable and a job keeps the one it launched with;
 * the launch is idempotent (also when two identical requests race); rows are claimed by one worker at a time and a
 * result is applied only by the lease holder; an expired lease is claimed again; finishing is claimed once; a retry
 * resets failed rows only, keeps verified ones and repeats safely; another account sees nothing. Runs with
 * `pnpm test:db` when TEST_DATABASE_URL points at a "_test" database; skipped otherwise.
 */
import { designToLayout, DEFAULT_DESIGN } from "../../entities/qr";
import { createLayoutRecord, designSettingsOf } from "../../entities/qr/model/design-schema";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  claimFinishes,
  claimRows,
  completeFinish,
  completeRow,
  createTemplate,
  jobOf,
  launchJob,
  listJobs,
  listTemplates,
  removeJob,
  removeTemplate,
  retryFailed,
  reviseTemplate,
  rowCounts,
  templateRevision,
  type LaunchRow,
} from "../batch/jobs";
import { newId } from "./ids";
import { runMigrations } from "./migrator";
import * as schema from "./schema";

vi.mock("server-only", () => ({}));

const url = process.env.TEST_DATABASE_URL;
function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("expected a value");
  return value;
}
const record = (caption: string) => {
  const d = { ...DEFAULT_DESIGN, preset: "caption" as const, caption };
  return must(createLayoutRecord(designToLayout(d), designSettingsOf(d)));
};
const patterns = (content = "https://brand.com/products/{{id}}") => ({
  kind: "url" as const,
  content,
  caption: "Serial {{id}}",
  filename: "product-{{id}}.svg",
});
const rows = (n: number, prefix = "https://brand.com/products/"): LaunchRow[] =>
  Array.from({ length: n }, (_, i) => {
    const id = String(124 + i).padStart(6, "0");
    return { sheetRow: i + 2, id, values: { id }, payload: `${prefix}${id}`, caption: `Serial ${id}`, filename: `product-${id}.svg` };
  });

describe.skipIf(!url)("Batch Studio (HEY-213, real PostgreSQL)", () => {
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  const tag = newId().slice(0, 8);
  const owner = { id: `bt-owner-${tag}`, name: "Ana", email: `bt-o-${tag}@example.com` };
  const other = { id: `bt-other-${tag}`, name: "Someone else", email: `bt-x-${tag}@example.com` };

  beforeAll(async () => {
    await runMigrations(url as string);
    pool = new Pool({ connectionString: url, max: 8 });
    db = drizzle(pool, { schema, casing: "snake_case" });
    await db.insert(schema.user).values([owner, other]).onConflictDoNothing();
  });
  afterAll(async () => {
    await db.delete(schema.user).where(eq(schema.user.id, owner.id));
    await db.delete(schema.user).where(eq(schema.user.id, other.id));
    await pool.end();
  });

  // Only this file's jobs: other test files may share the database.
  const mine = async (token: string, limit = 100) => {
    const claims = await claimRows(db, limit, token);
    return claims.filter((c) => c.userId === owner.id || c.userId === other.id);
  };

  it("saves revisions immutably, and a job keeps the revision it launched with", async () => {
    const t = must(
      await createTemplate(db, owner.id, { name: "Product label", design: record("Serial {{id}}"), patterns: patterns() }, newId),
    );
    expect(t.revision).toBe(1);
    const job = await launchJob(
      db,
      owner.id,
      {
        templateId: t.templateId,
        revisionId: t.revisionId,
        format: "svg",
        idempotencyKey: `rev-${tag}`,
        sourceName: "a.csv",
        skipped: 0,
        rows: rows(3),
      },
      newId,
    );
    expect(job.ok && job.created).toBe(true);
    const r2 = must(
      await reviseTemplate(
        db,
        owner.id,
        t.templateId,
        { name: "Product label", design: record("Lot {{id}}"), patterns: patterns("https://brand.com/p/{{id}}") },
        newId,
      ),
    );
    expect(r2.revision).toBe(2);
    const first = must(await templateRevision(db, owner.id, t.templateId, 1));
    expect(first.revision.patterns.content).toBe("https://brand.com/products/{{id}}");
    expect(first.revision.design.layout.caption.text).toBe("Serial {{id}}");
    if (!job.ok) return;
    const j = must(await jobOf(db, owner.id, job.job.id));
    expect([j.revision.revision, j.template.revision]).toEqual([1, 2]);
    const stored = await db.query.batchRow.findMany({ where: eq(schema.batchRow.jobId, job.job.id) });
    expect(stored.map((r) => r.payload).sort()).toEqual(rows(3).map((r) => r.payload));
    const list = await listTemplates(db, owner.id);
    expect(list.find((x) => x.id === t.templateId)).toMatchObject({ revision: 2, runs: 1 });
  });

  it("the same launch key returns the same job, also when two requests race", async () => {
    const t = must(await createTemplate(db, owner.id, { name: "Bin tag", design: record(""), patterns: patterns() }, newId));
    const input = {
      templateId: t.templateId,
      revisionId: t.revisionId,
      format: "png" as const,
      idempotencyKey: `race-${tag}`,
      sourceName: "b.csv",
      skipped: 0,
      rows: rows(5),
    };
    const [a, b] = await Promise.all([launchJob(db, owner.id, input, newId), launchJob(db, owner.id, input, newId)]);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.job.id).toBe(b.job.id);
    expect([a.created, b.created].sort()).toEqual([false, true]);
    const n = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.batchRow)
      .where(eq(schema.batchRow.jobId, a.job.id));
    expect(n[0]?.n).toBe(5);
  });

  it("refuses another account's template revision, and hides jobs and templates across accounts", async () => {
    const t = must(await createTemplate(db, owner.id, { name: "Private", design: record(""), patterns: patterns() }, newId));
    const r = await launchJob(
      db,
      other.id,
      {
        templateId: t.templateId,
        revisionId: t.revisionId,
        format: "svg",
        idempotencyKey: `x-${tag}`,
        sourceName: "c.csv",
        skipped: 0,
        rows: rows(1),
      },
      newId,
    );
    expect(r).toEqual({ ok: false, error: "not_found" });
    expect(await templateRevision(db, other.id, t.templateId)).toBeNull();
    expect(await reviseTemplate(db, other.id, t.templateId, { name: "x", design: record(""), patterns: patterns() }, newId)).toBeNull();
    const ownerJobs = await listJobs(db, owner.id);
    expect(ownerJobs.length).toBeGreaterThan(0);
    expect(await jobOf(db, other.id, must(ownerJobs[0]).job.id)).toBeNull();
    expect(await retryFailed(db, other.id, must(ownerJobs[0]).job.id)).toBeNull();
    expect((await listTemplates(db, other.id)).length).toBe(0);
  });

  it("claims each row once across concurrent workers, applies results only for the lease holder, and recovers expired leases", async () => {
    // Settle every earlier job of this file first, so only this job's rows are in play.
    for (;;) {
      const claims = await mine(`drain-${tag}`);
      if (!claims.length) break;
      for (const c of claims) await completeRow(db, c, { status: "failed", error: "test" });
    }
    const t = must(await createTemplate(db, owner.id, { name: "Workers", design: record(""), patterns: patterns() }, newId));
    const job = await launchJob(
      db,
      owner.id,
      {
        templateId: t.templateId,
        revisionId: t.revisionId,
        format: "svg",
        idempotencyKey: `w-${tag}`,
        sourceName: "d.csv",
        skipped: 0,
        rows: rows(30),
      },
      newId,
    );
    if (!job.ok) throw new Error("launch");
    const [a, b, c] = await Promise.all([mine(`A-${tag}`, 12), mine(`B-${tag}`, 12), mine(`C-${tag}`, 12)]);
    const ids = [...a, ...b, ...c].filter((x) => x.jobId === job.job.id).map((x) => x.rowId);
    expect(ids.length).toBe(30);
    expect(new Set(ids).size).toBe(30);
    const one = must(a.find((x) => x.jobId === job.job.id));
    // Another token can't write this row's result.
    expect(await completeRow(db, { ...one, token: "someone-else" }, { status: "failed", error: "x" })).toBe(false);
    expect(await completeRow(db, one, { status: "verified", fileKey: "k", bytes: 1, decoded: one.payload })).toBe(true);
    // A repeated completion (the same worker again) changes nothing.
    expect(await completeRow(db, one, { status: "failed", error: "late" })).toBe(false);
    // A worker that died: its lease runs out and another worker claims the row again.
    const dead = must(b.find((x) => x.jobId === job.job.id));
    await db
      .update(schema.batchRow)
      .set({ leaseUntil: sql`now() - interval '1 second'` })
      .where(eq(schema.batchRow.id, dead.rowId));
    const again = (await mine(`D-${tag}`)).filter((x) => x.jobId === job.job.id);
    expect(again.map((x) => x.rowId)).toEqual([dead.rowId]);
    expect(again[0]?.attempts).toBe(2);
    expect(await completeRow(db, dead, { status: "verified", fileKey: "k", bytes: 1, decoded: "" })).toBe(false);
  });

  it("finishes a job once, then a retry resets only failed rows, keeps verified ones and repeats safely", async () => {
    const t = must(await createTemplate(db, owner.id, { name: "Retry", design: record(""), patterns: patterns() }, newId));
    const job = await launchJob(
      db,
      owner.id,
      {
        templateId: t.templateId,
        revisionId: t.revisionId,
        format: "svg",
        idempotencyKey: `r-${tag}`,
        sourceName: "e.csv",
        skipped: 2,
        rows: rows(10),
      },
      newId,
    );
    if (!job.ok) throw new Error("launch");
    for (;;) {
      const claims = (await mine(`R-${tag}`)).filter((c) => c.jobId === job.job.id || true);
      if (!claims.length) break;
      for (const c of claims) {
        const fail = c.jobId === job.job.id && c.position % 4 === 3; // positions 3 and 7
        await completeRow(
          db,
          c,
          fail
            ? { status: "failed", error: "decode_mismatch" }
            : { status: "verified", fileKey: `f-${c.rowId}`, bytes: 10, decoded: c.payload },
        );
      }
    }
    const [f1, f2] = await Promise.all([claimFinishes(db, `F1-${tag}`, 50), claimFinishes(db, `F2-${tag}`, 50)]);
    const finishers = [...f1, ...f2].filter((f) => f.job.id === job.job.id);
    expect(finishers.length).toBe(1);
    const fin = must(finishers[0]);
    expect(await completeFinish(db, { ...fin, token: "stale" }, { key: "z", name: "z.zip", files: 8, partial: true })).toBe(false);
    expect(await completeFinish(db, fin, { key: "z", name: "z-partial.zip", files: 8, partial: true })).toBe(true);
    let j = must(await jobOf(db, owner.id, job.job.id));
    expect([j.job.status, j.job.verified, j.job.failed, j.job.zipPartial]).toEqual(["partial", 8, 2, true]);
    const verifiedBefore = await db.query.batchRow.findMany({ where: eq(schema.batchRow.jobId, job.job.id) });

    const [r1, r2] = await Promise.all([retryFailed(db, owner.id, job.job.id), retryFailed(db, owner.id, job.job.id)]);
    expect([r1?.started, r2?.started].sort()).toEqual([false, true]);
    const started = must([r1, r2].find((r) => r?.started));
    expect(started.started && started.rows).toBe(2);
    expect(await rowCounts(db, job.job.id)).toEqual({ pending: 2, processing: 0, verified: 8, failed: 0 });
    const retryClaims = (await mine(`RR-${tag}`)).filter((c) => c.jobId === job.job.id);
    expect(retryClaims.map((c) => c.position).sort()).toEqual([3, 7]);
    expect(retryClaims.every((c) => c.round === 1)).toBe(true);
    for (const c of retryClaims) await completeRow(db, c, { status: "verified", fileKey: `f-${c.rowId}`, bytes: 10, decoded: c.payload });
    const fin2 = must((await claimFinishes(db, `F3-${tag}`, 50)).find((f) => f.job.id === job.job.id));
    expect(await completeFinish(db, fin2, { key: "z2", name: "z.zip", files: 10, partial: false })).toBe(true);
    j = must(await jobOf(db, owner.id, job.job.id));
    expect([j.job.status, j.job.verified, j.job.failed, j.job.retries, j.revision.revision]).toEqual(["done", 10, 0, 1, 1]);
    // Verified rows were never touched by the retry: same file key, round 0, same payload.
    const after = await db.query.batchRow.findMany({ where: eq(schema.batchRow.jobId, job.job.id) });
    for (const b of verifiedBefore.filter((r) => r.status === "verified")) {
      const a = must(after.find((r) => r.id === b.id));
      expect([a.fileKey, a.round, a.payload, a.updatedAt.getTime()]).toEqual([b.fileKey, 0, b.payload, b.updatedAt.getTime()]);
    }
    expect(
      after
        .filter((r) => r.round === 1)
        .map((r) => r.position)
        .sort(),
    ).toEqual([3, 7]);
    // A retry of a completed job starts nothing.
    expect((await retryFailed(db, owner.id, job.job.id))?.started).toBe(false);
  });

  it("removes a finished batch (owner only, never while running) and a template with its revisions and batches", async () => {
    const t = must(await createTemplate(db, owner.id, { name: "To remove", design: record(""), patterns: patterns() }, newId));
    const job = await launchJob(
      db,
      owner.id,
      {
        templateId: t.templateId,
        revisionId: t.revisionId,
        format: "svg",
        idempotencyKey: `rm-${tag}`,
        sourceName: "rm.csv",
        skipped: 0,
        rows: rows(2),
      },
      newId,
    );
    if (!job.ok) throw new Error("launch");
    // Running: refused, for the owner too; another account doesn't find it.
    expect(await removeJob(db, owner.id, job.job.id)).toEqual({ ok: false, error: "running" });
    expect(await removeTemplate(db, owner.id, t.templateId)).toEqual({ ok: false, error: "running" });
    expect(await removeJob(db, other.id, job.job.id)).toEqual({ ok: false, error: "not_found" });
    for (;;) {
      const claims = (await mine(`RM-${tag}`)).filter((c) => c.jobId === job.job.id || true);
      if (!claims.length) break;
      for (const c of claims)
        await completeRow(db, c, { status: "verified", fileKey: `files/${c.rowId}.svg`, bytes: 1, decoded: c.payload });
    }
    for (const f of await claimFinishes(db, `RMF-${tag}`, 50))
      await completeFinish(db, f, { key: `zip/${f.job.id}.zip`, name: "z.zip", files: 2, partial: false });
    const second = await launchJob(
      db,
      owner.id,
      {
        templateId: t.templateId,
        revisionId: t.revisionId,
        format: "svg",
        idempotencyKey: `rm2-${tag}`,
        sourceName: "rm.csv",
        skipped: 0,
        rows: rows(1),
      },
      newId,
    );
    if (!second.ok) throw new Error("launch");
    for (const c of await mine(`RM2-${tag}`))
      await completeRow(db, c, { status: "verified", fileKey: `files/${c.rowId}.svg`, bytes: 1, decoded: c.payload });
    for (const f of await claimFinishes(db, `RMF2-${tag}`, 50))
      await completeFinish(db, f, { key: `zip/${f.job.id}.zip`, name: "z.zip", files: 1, partial: false });

    const removed = await removeJob(db, owner.id, job.job.id);
    expect(removed.ok && removed.keys).toEqual(expect.arrayContaining([`zip/${job.job.id}.zip`]));
    expect(removed.ok && removed.keys.length).toBe(3); // two row files and the ZIP
    expect(await jobOf(db, owner.id, job.job.id)).toBeNull();
    expect(
      Number(
        (
          await db
            .select({ n: sql<number>`count(*)::int` })
            .from(schema.batchRow)
            .where(eq(schema.batchRow.jobId, job.job.id))
        )[0]?.n,
      ),
    ).toBe(0);
    // Another account can't remove the template; the owner removes it with its revisions and remaining batch.
    expect(await removeTemplate(db, other.id, t.templateId)).toEqual({ ok: false, error: "not_found" });
    const gone = await removeTemplate(db, owner.id, t.templateId);
    expect(gone.ok && gone.keys.length).toBe(2); // the second batch's row file and ZIP
    expect(await templateRevision(db, owner.id, t.templateId)).toBeNull();
    expect(
      await db.query.batchTemplateRevision.findFirst({ where: eq(schema.batchTemplateRevision.templateId, t.templateId) }),
    ).toBeUndefined();
    expect(await jobOf(db, owner.id, second.job.id)).toBeNull();
  });
});
