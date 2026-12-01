/**
 * HEY-209 destination monitoring on real PostgreSQL: the state machine, incidents, the alert outbox, concurrency and
 * eligibility. Runs with `pnpm test:db` when TEST_DATABASE_URL points at a "_test" database; skipped otherwise.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  applyCheck,
  claimDue,
  claimEmails,
  emailContext,
  finishEmail,
  ineligibility,
  monitorViews,
  releaseIneligible,
  syncMonitors,
  type Claim,
} from "../monitor/monitor";
import type { ProbeResult } from "../monitor/probe";
import { changeDestination } from "../qr/destination";
import { incrementScan } from "../qr/scans";
import { newId } from "./ids";
import { runMigrations } from "./migrator";
import * as schema from "./schema";

const url = process.env.TEST_DATABASE_URL;
/** The value, or the test fails here (the project forbids non-null assertions). */
function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("expected a value");
  return value;
}
const ok: ProbeResult = { outcome: "ok", reason: "http_200", httpStatus: 200, durationMs: 120 };
const notFound: ProbeResult = { outcome: "fail", reason: "http_404", httpStatus: 404, durationMs: 80 };
const blocked: ProbeResult = { outcome: "inconclusive", reason: "blocked", httpStatus: 403, durationMs: 60 };

describe.skipIf(!url)("destination monitoring (HEY-209, real PostgreSQL)", () => {
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  const tag = newId().slice(0, 8);
  const owner = { id: `lm-owner-${tag}`, name: "Monitor owner", email: `lm-${tag}@example.com` };
  const planless = { id: `lm-free-${tag}`, name: "No plan", email: `lm-free-${tag}@example.com` };
  const ids = { live: `lm-live-${tag}`, hosted: `lm-hosted-${tag}`, paused: `lm-paused-${tag}`, noPlan: `lm-noplan-${tag}` };
  const mine = Object.values(ids);

  /** Claims this test's code by itself (other rows in a shared test database are left alone). */
  const claimMine = async (token = newId()): Promise<Claim> => {
    await db
      .update(schema.linkMonitor)
      .set({ nextCheckAt: sql`now() + interval '1 day'` })
      .where(
        sql`qr_code_id not in (${sql.join(
          mine.map((m) => sql`${m}`),
          sql`, `,
        )})`,
      );
    await db
      .update(schema.linkMonitor)
      .set({ nextCheckAt: sql`now() - interval '1 second'`, leaseUntil: null })
      .where(eq(schema.linkMonitor.qrCodeId, ids.live));
    const claims = await claimDue(db, 50, token);
    const c = claims.find((x) => x.qrCodeId === ids.live);
    if (!c) throw new Error("not claimed");
    return c;
  };
  const check = async (r: ProbeResult) => applyCheck(db, await claimMine(), r);
  const emails = () =>
    db
      .select({ kind: schema.monitorEmail.kind, status: schema.monitorEmail.status, incident: schema.monitorEmail.incidentId })
      .from(schema.monitorEmail)
      .innerJoin(schema.linkIncident, eq(schema.linkIncident.id, schema.monitorEmail.incidentId))
      .where(eq(schema.linkIncident.qrCodeId, ids.live));
  const incidents = () =>
    db.query.linkIncident.findMany({ where: eq(schema.linkIncident.qrCodeId, ids.live), orderBy: (i, { asc }) => [asc(i.openedAt)] });
  const monitor = () => db.query.linkMonitor.findFirst({ where: eq(schema.linkMonitor.qrCodeId, ids.live) });
  /** The outbox as a run delivers it: every claimable email marked sent. */
  const deliverAll = async () => {
    for (const job of await claimEmails(db, 50)) {
      const ctx = await emailContext(db, job);
      await finishEmail(db, job, ctx ? { kind: "sent", providerId: `test-${job.id}` } : { kind: "cancelled" });
    }
  };

  beforeAll(async () => {
    await runMigrations(url as string);
    pool = new Pool({ connectionString: url, max: 4 });
    db = drizzle(pool, { schema, casing: "snake_case" });
    await db.insert(schema.user).values([owner, planless]).onConflictDoNothing();
    await db.insert(schema.subscription).values({
      id: `lm-sub-${tag}`,
      userId: owner.id,
      stripeSubscriptionId: `sub_lm_${tag}`,
      stripePriceId: "price_lm",
      status: "active",
      activeCodeLimit: 5,
      plan: "starter",
      currentPeriodStart: new Date(Date.now() - 86_400_000),
      currentPeriodEnd: new Date(Date.now() + 20 * 86_400_000),
      cancelAtPeriodEnd: false,
    });
    const code = (id: string, over: Partial<typeof schema.qrCode.$inferInsert> = {}): typeof schema.qrCode.$inferInsert => ({
      id,
      userId: owner.id,
      name: `Menu ${id}`,
      content: { type: "website", url: "https://example.com/menu" },
      model: "dynamic" as const,
      status: "active" as const,
      shortCode: `m${newId().slice(0, 6)}`,
      destination: "https://example.com/menu",
      ...over,
    });
    await db
      .insert(schema.qrCode)
      .values([
        code(ids.live),
        code(ids.hosted, { content: { type: "menu" } as never, destination: null }),
        code(ids.paused, { status: "paused" }),
        code(ids.noPlan, { userId: planless.id }),
      ]);
  });
  afterAll(async () => {
    await db?.delete(schema.user).where(inArray(schema.user.id, [owner.id, planless.id]));
    await pool?.end();
  });
  beforeEach(async () => {
    await db.delete(schema.linkIncident).where(eq(schema.linkIncident.qrCodeId, ids.live));
    await db.delete(schema.linkCheck).where(eq(schema.linkCheck.qrCodeId, ids.live));
    await db.delete(schema.linkMonitor).where(inArray(schema.linkMonitor.qrCodeId, mine));
    await db.update(schema.qrCode).set({ destination: "https://example.com/menu", status: "active" }).where(eq(schema.qrCode.id, ids.live));
    await syncMonitors(db);
  });

  it("adds monitors for active Dynamic website codes only; the plan is checked per run with the short link's rule", async () => {
    const rows = await db.query.linkMonitor.findMany({ where: inArray(schema.linkMonitor.qrCodeId, mine) });
    expect(rows.map((r) => r.qrCodeId).sort()).toEqual([ids.live, ids.noPlan].sort());
    expect(rows.every((r) => r.status === "pending")).toBe(true);
    expect(await ineligibility(db, ids.live)).toBeNull();
    expect(await ineligibility(db, ids.noPlan)).toBe("no_plan");
    expect(await ineligibility(db, ids.paused)).toBe("paused");
    expect(await ineligibility(db, ids.hosted)).toBe("hosted");
  });

  it("healthy → one failure (no email) → confirmed outage (one email) → still down (no duplicate) → recovery → a new outage", async () => {
    expect(await check(ok)).toMatchObject({ applied: true, status: "ok" });
    expect(await check(notFound)).toMatchObject({ applied: true, status: "failing", opened: null });
    expect(await emails()).toHaveLength(0);
    const m1 = await monitor();
    expect(m1?.failures).toBe(1);
    // After one failure the next check comes sooner (5 minutes, not 10).
    expect((must(m1).nextCheckAt.getTime() - Date.now()) / 60_000).toBeLessThan(6);

    const confirmed = await check(notFound);
    expect(confirmed).toMatchObject({ applied: true, status: "down" });
    expect(confirmed.applied && confirmed.opened).toBeTruthy();
    expect(await emails()).toEqual([expect.objectContaining({ kind: "down", status: "pending" })]);
    await deliverAll();

    expect(await check(notFound)).toMatchObject({ applied: true, status: "down", opened: null });
    expect((await emails()).filter((e) => e.kind === "down")).toHaveLength(1);
    expect(await incidents()).toHaveLength(1);

    const recovered = await check(ok);
    expect(recovered).toMatchObject({ applied: true, status: "ok" });
    const [first] = await incidents();
    expect(first).toMatchObject({ closeReason: "recovered", reason: "http_404", httpStatus: 404 });
    expect((await emails()).map((e) => `${e.kind}:${e.status}`).sort()).toEqual(["down:sent", "recovered:pending"]);
    await deliverAll();

    await check(notFound);
    await check(notFound);
    const all = await incidents();
    expect(all).toHaveLength(2);
    expect(all[1]?.closedAt).toBeNull();
    expect((await emails()).filter((e) => e.kind === "down")).toHaveLength(2);
  });

  it("inconclusive checks (the checker blocked or rate-limited) never count and never reset the streak", async () => {
    await check(ok);
    await check(blocked);
    await check(blocked);
    expect((await monitor())?.status).toBe("ok");
    await check(notFound);
    await check(blocked);
    expect((await monitor())?.failures).toBe(1);
    await check(notFound);
    expect((await monitor())?.status).toBe("down");
    expect(await emails()).toHaveLength(1);
  });

  it("a link that comes back before the alert went out: the unsent alert is cancelled, no 'works again' email", async () => {
    await check(notFound);
    await check(notFound);
    await check(ok);
    expect((await emails()).map((e) => `${e.kind}:${e.status}`)).toEqual(["down:cancelled"]);
    expect(await claimEmails(db, 50).then((j) => j.filter((x) => x.idempotencyKey.includes(ids.live)))).toHaveLength(0);
  });

  it("overlapping runs never claim the same monitor; a run that lost its lease can't write", async () => {
    await db
      .update(schema.linkMonitor)
      .set({ nextCheckAt: sql`now() - interval '1 second'` })
      .where(eq(schema.linkMonitor.qrCodeId, ids.live));
    const [a, b] = await Promise.all([claimDue(db, 50, "run-a"), claimDue(db, 50, "run-b")]);
    const holders = [...a, ...b].filter((c) => c.qrCodeId === ids.live);
    expect(holders).toHaveLength(1);
    const held = must(holders[0]);
    // The lease runs out (the run died), another run takes it: the first run's late result is refused.
    await db
      .update(schema.linkMonitor)
      .set({ leaseUntil: sql`now() - interval '1 second'` })
      .where(eq(schema.linkMonitor.qrCodeId, ids.live));
    const taken = must((await claimDue(db, 50, "run-c")).find((c) => c.qrCodeId === ids.live));
    expect(await applyCheck(db, held, notFound)).toEqual({ applied: false, why: "lease_lost" });
    expect(await applyCheck(db, taken, ok)).toMatchObject({ applied: true, status: "ok" });
  });

  it("a destination edit while a check is in flight: the old result is discarded, no alert, and the new revision is due now", async () => {
    await check(notFound);
    const inFlight = await claimMine();
    const qr = await db.query.qrCode.findFirst({ where: eq(schema.qrCode.id, ids.live) });
    const changed = await changeDestination(db, owner.id, ids.live, "https://example.com/new-menu", must(qr).destinationRevision);
    expect(changed.ok).toBe(true);
    expect(await applyCheck(db, inFlight, notFound)).toEqual({ applied: false, why: "stale_revision" });
    expect(await emails()).toHaveLength(0);
    const m = await monitor();
    expect(m).toMatchObject({
      status: "pending",
      failures: 0,
      destination: "https://example.com/new-menu",
      revision: must(qr).destinationRevision + 1,
    });
    expect(must(m).nextCheckAt.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
    // The printed short link and the scan history stay.
    const after = await db.query.qrCode.findFirst({ where: eq(schema.qrCode.id, ids.live) });
    expect(after?.shortCode).toBe(qr?.shortCode);
  });

  it("an outage fixed by changing the destination closes as 'fixed', without a 'works again' email", async () => {
    await check(notFound);
    await check(notFound);
    await deliverAll();
    const qr = await db.query.qrCode.findFirst({ where: eq(schema.qrCode.id, ids.live) });
    await changeDestination(db, owner.id, ids.live, "https://example.com/menu-v2", must(qr).destinationRevision);
    await check(ok);
    expect((await incidents())[0]).toMatchObject({ closeReason: "fixed" });
    expect((await emails()).map((e) => e.kind)).toEqual(["down"]);
    const view = (await monitorViews(db, [ids.live], { checks: 5 })).get(ids.live);
    expect(view?.incident).toMatchObject({ open: false, closeReason: "fixed" });
    expect(view?.checks).toHaveLength(1);
  });

  it("a code that leaves monitoring (paused, plan ended) ends its incident quietly", async () => {
    await check(notFound);
    await check(notFound);
    await db.update(schema.qrCode).set({ status: "paused" }).where(eq(schema.qrCode.id, ids.live));
    const claim = await claimMine();
    expect(await ineligibility(db, ids.live)).toBe("paused");
    await releaseIneligible(db, claim);
    expect((await incidents())[0]).toMatchObject({ closeReason: "ended" });
    expect((await emails()).map((e) => `${e.kind}:${e.status}`)).toEqual(["down:cancelled"]);
  });

  it("alert emails: claimed once under concurrency, retried with the same key, and an unknown outcome is re-sent safely", async () => {
    await check(notFound);
    await check(notFound);
    const [x, y] = await Promise.all([claimEmails(db, 50), claimEmails(db, 50)]);
    const mineX = x.filter((j) => j.idempotencyKey.startsWith("link-down:"));
    const mineY = y.filter((j) => j.idempotencyKey.startsWith("link-down:"));
    const [open] = await incidents();
    const job = must([...mineX, ...mineY].find((j) => j.incidentId === open?.id));
    expect(job).toBeTruthy();
    expect(new Set([...mineX, ...mineY].map((j) => j.id)).size).toBe(mineX.length + mineY.length);
    // A failed send: back to pending with the same idempotency key, a later attempt.
    await finishEmail(db, job, { kind: "retry", error: "rate_limit_exceeded" });
    const retried = await db.query.monitorEmail.findFirst({ where: eq(schema.monitorEmail.id, job.id) });
    expect(retried).toMatchObject({ status: "pending", attempts: 1, idempotencyKey: job.idempotencyKey });
    expect(must(retried).nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
    // A send that never reported back (the run died while "sending"): reclaimed after its lease, same key.
    await db
      .update(schema.monitorEmail)
      .set({ status: "sending", leaseUntil: sql`now() - interval '1 second'`, nextAttemptAt: sql`now()` })
      .where(eq(schema.monitorEmail.id, job.id));
    const again = (await claimEmails(db, 50)).find((j) => j.id === job.id);
    expect(again).toMatchObject({ idempotencyKey: job.idempotencyKey, attempts: 2 });
    await finishEmail(db, must(again), { kind: "sent", providerId: "re_123" });
    expect(await db.query.monitorEmail.findFirst({ where: eq(schema.monitorEmail.id, job.id) })).toMatchObject({
      status: "sent",
      providerId: "re_123",
    });
    expect((await claimEmails(db, 50)).some((j) => j.id === job.id)).toBe(false);
  });

  it("monitoring never touches the scan counter; a real scan still counts", async () => {
    const sum = async () =>
      (await db.select().from(schema.scanDaily).where(eq(schema.scanDaily.qrCodeId, ids.live))).reduce((n, r) => n + r.count, 0);
    const before = await sum();
    await check(ok);
    await check(notFound);
    await check(notFound);
    await deliverAll();
    expect(await sum()).toBe(before);
    await incrementScan(db, ids.live);
    expect(await sum()).toBe(before + 1);
    expect(
      await db
        .select()
        .from(schema.linkCheck)
        .where(and(eq(schema.linkCheck.qrCodeId, ids.live))),
    ).toHaveLength(3);
  });
});
