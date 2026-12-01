/**
 * Permanent QR cleanup on real PostgreSQL: Delete hides at once and Undo works inside the window; after it, the code,
 * its layouts and owned rows are gone, its exclusive export objects are removed through the retryable queue, and
 * everything else stays (active codes, drafts, accounts, subscriptions, purchases, short-code reservations, shared
 * export objects). Codes with financial history are reported and kept. Reruns and a failing storage are covered.
 * Runs with `pnpm test:db` when TEST_DATABASE_URL points at a "_test" database; skipped otherwise.
 */
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_DESIGN, designToLayout } from "../../entities/qr";
import { restoreQrCodes, RESTORE_WINDOW_MS, softDeleteQrCodes } from "../qr/delete-qr";
import type { LogoStore } from "../qr/logo-assets";
import { processStorageDeletions, purgeBatch, purgeCutoff, purgeScope, PURGE_GRACE_MS, runQrPurge } from "../qr/purge-qr";
import { newId } from "./ids";
import { runMigrations } from "./migrator";
import * as schema from "./schema";

vi.mock("server-only", () => ({}));

const url = process.env.TEST_DATABASE_URL;
const card = designToLayout(DEFAULT_DESIGN);

describe.skipIf(!url)("Permanent QR cleanup (real PostgreSQL)", { timeout: 30_000 }, () => {
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  const tag = newId().slice(0, 8);
  const owner = { id: `pg-o-${tag}`, name: "Ana", email: `pg-o-${tag}@example.com` };
  const id = (s: string) => `pg-${tag}-${s}`;
  const later = (ms: number) => new Date(Date.now() + ms);
  const afterWindow = () => later(RESTORE_WINDOW_MS + PURGE_GRACE_MS + 60_000);
  const exists = async (qrId: string) => Boolean(await db.query.qrCode.findFirst({ where: (q, { eq }) => eq(q.id, qrId) }));

  const code = async (name: string, more: Partial<Omit<typeof schema.qrCode.$inferInsert, "id" | "userId" | "name" | "content">> = {}) => {
    await db.insert(schema.qrCode).values({ id: id(name), userId: owner.id, name, content: { type: "text", text: name }, ...more });
    await db
      .insert(schema.qrLayout)
      .values({ id: id(`${name}-l`), qrCodeId: id(name), name: "Main", design: { schemaVersion: 1, layout: card } });
  };
  const exportOf = async (name: string, key: string) =>
    db
      .insert(schema.exportFile)
      .values({ id: id(`${name}-x-${key}`), layoutId: id(`${name}-l`), format: "png", pixelWidth: 512, contentHash: key, storageKey: key });

  beforeAll(async () => {
    await runMigrations(url as string);
    pool = new Pool({ connectionString: url, max: 6 });
    db = drizzle(pool, { schema, casing: "snake_case" });
    await db.insert(schema.user).values(owner);
    await db.insert(schema.subscription).values({
      id: id("sub"),
      userId: owner.id,
      stripeSubscriptionId: `sub_${tag}`,
      stripePriceId: "price_pg",
      status: "active",
      activeCodeLimit: 5,
      plan: "starter",
      currentPeriodStart: new Date(Date.now() - 86_400_000),
      currentPeriodEnd: new Date(Date.now() + 20 * 86_400_000),
      cancelAtPeriodEnd: false,
    });
    await code("gone", { model: "dynamic", status: "active", shortCode: `pg${tag.slice(0, 6)}` });
    await db.insert(schema.scanDaily).values({ qrCodeId: id("gone"), day: "2026-11-30", count: 4 });
    await exportOf("gone", `exports/${tag}/own.png`);
    await exportOf("gone", `exports/${tag}/shared.png`);
    await code("active");
    await exportOf("active", `exports/${tag}/shared.png`);
    await code("draft", { status: "draft" });
    await code("paid");
    await db.insert(schema.purchase).values({
      id: id("purchase"),
      userId: owner.id,
      qrCodeId: id("paid"),
      amountTotal: 499,
      currency: "usd",
      status: "paid",
    });
  });
  afterAll(async () => {
    await db.delete(schema.purchase).where(eq(schema.purchase.userId, owner.id));
    await db.delete(schema.user).where(eq(schema.user.id, owner.id));
    await db.execute(sql`delete from storage_deletion where storage_key like ${`exports/${tag}/%`}`);
    await pool.end();
  });

  it("Delete hides the code at once and Undo works inside the window; the cleanup never takes it then", async () => {
    expect(await softDeleteQrCodes(db, owner.id, [id("gone")])).toEqual([id("gone")]);
    const hidden = await db.query.qrCode.findFirst({ where: (q, { and, eq, isNull }) => and(eq(q.id, id("gone")), isNull(q.deletedAt)) });
    expect(hidden).toBeUndefined();
    expect((await purgeBatch(db)).purged).toEqual([]); // inside the window: nothing
    expect(await restoreQrCodes(db, owner.id, [id("gone")])).toEqual({ ok: true, ids: [id("gone")] });
    expect((await purgeBatch(db, afterWindow())).purged).not.toContain(id("gone")); // restored: never eligible
  });

  it("dry run: eligible ids and counts by table, blocked codes with their records; changes nothing", async () => {
    await softDeleteQrCodes(db, owner.id, [id("gone"), id("paid")], new Date(Date.now() - 1000));
    const scope = await purgeScope(db, afterWindow());
    expect(scope.ids).toContain(id("gone"));
    expect(scope.ids).not.toContain(id("paid"));
    expect(scope.blocked).toContainEqual({ qrCodeId: id("paid"), table: "purchase", recordId: id("purchase") });
    const mine = await purgeScope(db, afterWindow()).then((s) => s.ids.filter((x) => x.startsWith(`pg-${tag}`)));
    expect(mine).toEqual([id("gone")]);
    expect(await exists(id("gone"))).toBe(true);
  });

  it("an Undo racing the cleanup wins: the code is rechecked under the lock", async () => {
    // Undo takes the account lock first; the cleanup waits for it, then sees deleted_at cleared.
    const now = afterWindow();
    let purge: Promise<{ purged: string[] }> | null = null;
    await db.transaction(async (tx) => {
      await tx.select().from(schema.user).where(eq(schema.user.id, owner.id)).for("update");
      purge = purgeBatch(db, now); // waits for the account lock
      await new Promise((r) => setTimeout(r, 300));
      await tx
        .update(schema.qrCode)
        .set({ deletedAt: null })
        .where(eq(schema.qrCode.id, id("gone")));
    });
    const raced = await (purge ?? Promise.resolve({ purged: [id("gone")] }));
    expect(raced.purged).not.toContain(id("gone"));
    expect(await exists(id("gone"))).toBe(true);
    await softDeleteQrCodes(db, owner.id, [id("gone")], new Date(Date.now() - 1000));
  });

  it("after the window the code, its layouts and owned rows are gone; everything else stays; reruns are harmless", async () => {
    const failing: LogoStore = {
      put: async () => undefined,
      get: async () => null,
      remove: async () => Promise.reject(new Error("S3 down")),
    };
    const run = await runQrPurge(db, failing, { now: afterWindow() });
    expect(run.purged).toBeGreaterThanOrEqual(1);
    expect(await exists(id("gone"))).toBe(false);
    expect(await db.query.qrLayout.findFirst({ where: (l, { eq }) => eq(l.id, id("gone-l")) })).toBeUndefined();
    expect(
      (
        await db
          .select()
          .from(schema.scanDaily)
          .where(eq(schema.scanDaily.qrCodeId, id("gone")))
      ).length,
    ).toBe(0);
    // Kept: the active code with its shared export, the draft, the blocked paid code and its purchase, the account,
    // the subscription and the short-code reservation.
    expect(await exists(id("active"))).toBe(true);
    expect(await exists(id("draft"))).toBe(true);
    expect(await exists(id("paid"))).toBe(true);
    expect(await db.query.purchase.findFirst({ where: (p, { eq }) => eq(p.id, id("purchase")) })).toBeTruthy();
    expect(await db.query.user.findFirst({ where: (u, { eq }) => eq(u.id, owner.id) })).toBeTruthy();
    expect(await db.query.subscription.findFirst({ where: (s, { eq }) => eq(s.id, id("sub")) })).toBeTruthy();
    const { rows } = await db.execute<{ n: number }>(
      sql`select count(*)::int as n from short_code_reservation where short_code = ${`pg${tag.slice(0, 6)}`}`,
    );
    expect(rows[0]?.n).toBe(1);
    // Only the exclusively owned object is queued; storage failed, so it stays queued with the error.
    const queued = await db
      .select()
      .from(schema.storageDeletion)
      .where(sql`storage_key like ${`exports/${tag}/%`}`);
    expect(queued.map((q) => [q.storageKey, q.attempts, q.lastError])).toEqual([[`exports/${tag}/own.png`, 1, "S3 down"]]);
    // A rerun removes nothing more and doesn't retry before the backoff.
    const again = await runQrPurge(db, failing, { now: afterWindow() });
    expect(again.purged).toBe(0);
    expect(
      (
        await db
          .select()
          .from(schema.storageDeletion)
          .where(sql`storage_key like ${`exports/${tag}/%`}`)
      )[0]?.attempts,
    ).toBe(1);
  });

  it("the storage queue retries later and succeeds; removing twice is safe", async () => {
    const removed: string[] = [];
    const ok: LogoStore = { put: async () => undefined, get: async () => null, remove: async (k) => void removed.push(k) };
    const done = await processStorageDeletions(db, ok, later(2 * 60 * 60 * 1000));
    expect(removed).toContain(`exports/${tag}/own.png`);
    expect(removed).not.toContain(`exports/${tag}/shared.png`);
    expect(done.failed).toBe(0);
    expect(
      await db
        .select()
        .from(schema.storageDeletion)
        .where(sql`storage_key like ${`exports/${tag}/%`}`),
    ).toEqual([]);
    expect((await processStorageDeletions(db, ok, later(3 * 60 * 60 * 1000))).removed).toBe(0);
  });

  it("the cutoff is the Undo window plus the grace", () => {
    const now = new Date("2026-12-01T12:00:00Z");
    expect(now.getTime() - purgeCutoff(now).getTime()).toBe(RESTORE_WINDOW_MS + PURGE_GRACE_MS);
  });
});
