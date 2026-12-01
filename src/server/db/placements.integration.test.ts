/**
 * HEY-210 QR placements on real PostgreSQL: atomic, idempotent creation against the plan's Dynamic slots, concurrency
 * with other batches and activations, name rules, ownership, the ZIP files' partial failure and retry, and scans by
 * placement. Runs with `pnpm test:db` when TEST_DATABASE_URL points at a "_test" database; skipped otherwise.
 */
import { and, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { accountUsage, activateDynamicCode } from "../billing/allowances";
import { createPlacements, placementsOf, prepareFiles, readyFiles, scansByPlacement } from "../placements/placements";
import { incrementScan } from "../qr/scans";
import { newId, newShortCode } from "./ids";
import { runMigrations } from "./migrator";
import * as schema from "./schema";

const url = process.env.TEST_DATABASE_URL;
const ids = { newId, newShortCode };
/** The value, or the test fails here (the project forbids non-null assertions). */
function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("expected a value");
  return value;
}

describe.skipIf(!url)("QR placements (HEY-210, real PostgreSQL)", () => {
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  const tag = newId().slice(0, 8);
  const users = {
    starter: { id: `pl-starter-${tag}`, name: "Starter owner", email: `pl-s-${tag}@example.com` },
    race: { id: `pl-race-${tag}`, name: "Race owner", email: `pl-r-${tag}@example.com` },
    studio: { id: `pl-studio-${tag}`, name: "Studio owner", email: `pl-t-${tag}@example.com` },
    other: { id: `pl-other-${tag}`, name: "Someone else", email: `pl-o-${tag}@example.com` },
  };
  const src = {
    starter: `pl-src-s-${tag}`,
    race: `pl-src-r-${tag}`,
    studio: `pl-src-t-${tag}`,
    hosted: `pl-src-h-${tag}`,
    statik: `pl-src-x-${tag}`,
    draft: `pl-draft-${tag}`,
  };
  const create = (userId: string, sourceQrCodeId: string, names: string[], key = newId()) =>
    createPlacements(db, { userId, sourceQrCodeId, names, idempotencyKey: key }, ids);
  const codesOf = async (userId: string) => (await db.select().from(schema.qrCode).where(eq(schema.qrCode.userId, userId))).length;

  beforeAll(async () => {
    await runMigrations(url as string);
    pool = new Pool({ connectionString: url, max: 6 });
    db = drizzle(pool, { schema, casing: "snake_case" });
    await db.insert(schema.user).values(Object.values(users)).onConflictDoNothing();
    const sub = (userId: string, plan: "starter" | "studio") => ({
      id: `pl-sub-${userId}`,
      userId,
      stripeSubscriptionId: `sub_${userId}`,
      stripePriceId: "price_pl",
      status: "active" as const,
      activeCodeLimit: plan === "studio" ? 25 : 5,
      plan,
      currentPeriodStart: new Date(Date.now() - 86_400_000),
      currentPeriodEnd: new Date(Date.now() + 20 * 86_400_000),
      cancelAtPeriodEnd: false,
    });
    await db
      .insert(schema.subscription)
      .values([sub(users.starter.id, "starter"), sub(users.race.id, "starter"), sub(users.studio.id, "studio")]);
    const code = (
      id: string,
      userId: string,
      over: Partial<typeof schema.qrCode.$inferInsert> = {},
    ): typeof schema.qrCode.$inferInsert => ({
      id,
      userId,
      name: "Little Fern Café menu",
      content: { type: "website", url: "https://littlefern.coffee/menu" },
      model: "dynamic",
      status: "active",
      shortCode: newShortCode(),
      destination: "https://littlefern.coffee/menu",
      ...over,
    });
    await db
      .insert(schema.qrCode)
      .values([
        code(src.starter, users.starter.id),
        code(src.race, users.race.id),
        code(src.studio, users.studio.id),
        code(src.hosted, users.starter.id, { content: { type: "menu" } as never, destination: null, status: "draft", shortCode: null }),
        code(src.statik, users.starter.id, { model: "static", shortCode: null, destination: null }),
        code(src.draft, users.race.id, { status: "draft", shortCode: null }),
      ]);
    await db.insert(schema.qrLayout).values(
      [src.starter, src.race, src.studio].flatMap((qrCodeId) => [
        { id: `${qrCodeId}-l1`, qrCodeId, name: "Table tent", design: { v: 1 } as never, sortOrder: 0 },
        { id: `${qrCodeId}-l2`, qrCodeId, name: "Sticker", design: { v: 2 } as never, sortOrder: 1 },
      ]),
    );
    await incrementScan(db, src.starter, "2026-11-20");
  });
  afterAll(async () => {
    await db?.delete(schema.user).where(
      inArray(
        schema.user.id,
        Object.values(users).map((u) => u.id),
      ),
    );
    await pool?.end();
  });

  it("Starter: the active source plus four placements fills 5 slots; a fifth is refused and nothing is created", async () => {
    expect((await accountUsage(db, users.starter.id)).dynamic).toEqual({ used: 1, limit: 5 });
    const res = await create(users.starter.id, src.starter, ["Table 01", "Table 02", "Window", "Packaging"]);
    expect(res).toMatchObject({ ok: true, created: true });
    if (!res.ok) throw new Error(res.error);
    expect(res.codes).toHaveLength(4);
    expect(new Set(res.codes.map((c) => c.shortCode)).size).toBe(4);
    expect((await accountUsage(db, users.starter.id)).dynamic.used).toBe(5);

    const before = await codesOf(users.starter.id);
    expect(await create(users.starter.id, src.starter, ["Counter"])).toEqual({
      ok: false,
      error: "limit",
      slots: { used: 5, limit: 5, available: 0 },
      required: 1,
    });
    expect(await codesOf(users.starter.id)).toBe(before);
  });

  it("each placement copies the design (every layout) and destination, with its own link; the source stays as it was", async () => {
    const list = await placementsOf(db, users.starter.id, src.starter);
    expect(list.map((p) => p.name)).toEqual(["Table 01", "Table 02", "Window", "Packaging"]);
    for (const p of list) {
      expect(p).toMatchObject({ status: "active", destination: "https://littlefern.coffee/menu" });
      const layouts = await db.query.qrLayout.findMany({ where: eq(schema.qrLayout.qrCodeId, p.qrCodeId) });
      expect(layouts.map((l) => [l.name, l.design]).sort()).toEqual([
        ["Sticker", { v: 2 }],
        ["Table tent", { v: 1 }],
      ]);
    }
    const source = await db.query.qrCode.findFirst({ where: eq(schema.qrCode.id, src.starter) });
    expect(source?.status).toBe("active");
    expect(list.map((p) => p.shortCode)).not.toContain(source?.shortCode);
    const sourceScans = await db.select().from(schema.scanDaily).where(eq(schema.scanDaily.qrCodeId, src.starter));
    expect(sourceScans.reduce((n, r) => n + r.count, 0)).toBe(1);
  });

  it("the same submission again returns the same group; the key with other names is refused", async () => {
    const key = newId();
    const first = await create(users.studio.id, src.studio, ["Bar", "Terrace"], key);
    const again = await create(users.studio.id, src.studio, [" Bar ", "Terrace"], key);
    expect(first.ok && again.ok && again.groupId === first.groupId && !again.created).toBe(true);
    expect(first.ok && again.ok && again.codes.map((c) => c.shortCode)).toEqual(first.ok && first.codes.map((c) => c.shortCode));
    expect(await create(users.studio.id, src.studio, ["Garden"], key)).toEqual({ ok: false, error: "key_reused" });
    expect((await placementsOf(db, users.studio.id, src.studio)).length).toBe(2);
  });

  it("row problems: empty, duplicate (any case), too long, and a name the source already has", async () => {
    const res = await create(users.studio.id, src.studio, ["Hall", "", "hall", "x".repeat(41), "bar"]);
    expect(res).toEqual({
      ok: false,
      error: "invalid",
      problems: [
        { index: 1, problem: "empty" },
        { index: 2, problem: "duplicate" },
        { index: 3, problem: "too_long" },
        { index: 4, problem: "exists" },
      ],
    });
  });

  it("Studio's 25 slots hold the source plus 10 more placements in one batch", async () => {
    const usage = await accountUsage(db, users.studio.id);
    expect(usage.dynamic.limit).toBe(25);
    const names = Array.from({ length: 10 }, (_, i) => `Table ${String(i + 1).padStart(2, "0")}`);
    expect(await create(users.studio.id, src.studio, names)).toMatchObject({ ok: true, created: true });
    expect((await accountUsage(db, users.studio.id)).dynamic.used).toBe(usage.dynamic.used + 10);
  });

  it("concurrent batches and an activation never exceed the slots, and no batch is partly created", async () => {
    // Starter, source active: 4 free. Two batches of 3 and an activation race for them.
    const [a, b, act] = await Promise.all([
      create(users.race.id, src.race, ["A1", "A2", "A3"]),
      create(users.race.id, src.race, ["B1", "B2", "B3"]),
      activateDynamicCode(db, users.race.id, src.draft, newShortCode),
    ]);
    const usage = await accountUsage(db, users.race.id);
    expect(usage.dynamic.used).toBeLessThanOrEqual(5);
    const okBatches = [a, b].filter((r) => r.ok);
    expect(okBatches.length).toBeLessThanOrEqual(1);
    const placed = await placementsOf(db, users.race.id, src.race);
    expect(placed.length).toBe(okBatches.length * 3);
    expect(usage.dynamic.used).toBe(1 + placed.length + (act.ok ? 1 : 0));
  });

  it("only the owner: another account, a hosted page and a static code are refused", async () => {
    expect(await create(users.other.id, src.starter, ["Mine"])).toEqual({ ok: false, error: "not_found" });
    expect(await create(users.starter.id, src.hosted, ["Mine"])).toEqual({ ok: false, error: "hosted" });
    expect(await create(users.starter.id, src.statik, ["Mine"])).toEqual({ ok: false, error: "not_dynamic" });
    expect(await placementsOf(db, users.other.id, src.starter)).toEqual([]);
  });

  it("ZIP files: a failed render is retried alone; ready files stay; links and slots are untouched", async () => {
    const list = await placementsOf(db, users.starter.id, src.starter);
    const packaging = list.find((p) => p.name === "Packaging");
    const failing = async (f: { qrCodeId: string; layoutId: string; format: string }) => {
      if (f.qrCodeId === packaging?.qrCodeId && f.format === "png") throw new Error("render");
      return { name: `${f.qrCodeId}-${f.layoutId}.${f.format}`, data: Buffer.from(f.qrCodeId) };
    };
    const first = await prepareFiles(db, users.starter.id, src.starter, failing, newId);
    expect(first).toHaveLength(4 * 2 * 2);
    expect(first.filter((f) => f.status === "failed").length).toBe(2);
    expect((await readyFiles(db, users.starter.id, src.starter)).length).toBe(14);
    const slotsBefore = (await accountUsage(db, users.starter.id)).dynamic.used;
    const linksBefore = (await placementsOf(db, users.starter.id, src.starter)).map((p) => p.shortCode);

    const second = await prepareFiles(
      db,
      users.starter.id,
      src.starter,
      async (f) => ({ name: `${f.qrCodeId}-${f.layoutId}.${f.format}`, data: Buffer.from("ok") }),
      newId,
    );
    expect(second.every((f) => f.status === "ready")).toBe(true);
    // Only the two failed files were rendered again: their attempts went up, the ready ones' didn't.
    const retried = await db
      .select()
      .from(schema.placementFile)
      .where(and(eq(schema.placementFile.qrCodeId, packaging?.qrCodeId ?? ""), eq(schema.placementFile.format, "png")));
    expect(retried.every((r) => r.attempts === 2)).toBe(true);
    const untouched = await db.select().from(schema.placementFile).where(eq(schema.placementFile.format, "svg"));
    expect(untouched.filter((r) => list.some((p) => p.qrCodeId === r.qrCodeId)).every((r) => r.attempts === 1)).toBe(true);
    expect((await readyFiles(db, users.starter.id, src.starter)).length).toBe(16);
    expect((await accountUsage(db, users.starter.id)).dynamic.used).toBe(slotsBefore);
    expect((await placementsOf(db, users.starter.id, src.starter)).map((p) => p.shortCode)).toEqual(linksBefore);
    // Another account gets nothing.
    expect(await readyFiles(db, users.other.id, src.starter)).toEqual([]);
  });

  it("scans by placement: the chosen UTC days only, zero rows listed, the source's scans separate", async () => {
    const list = await placementsOf(db, users.starter.id, src.starter);
    const [t1, t2, w] = [must(list[0]), must(list[1]), must(list[2])];
    await incrementScan(db, t1.qrCodeId, "2026-11-28");
    await incrementScan(db, t1.qrCodeId, "2026-11-28");
    await incrementScan(db, t2.qrCodeId, "2026-11-29");
    await incrementScan(db, w.qrCodeId, "2026-10-01");
    const rows = await scansByPlacement(db, users.starter.id, src.starter, "2026-11-28", "2026-11-28");
    expect(rows.map((r) => [r.name, r.scans])).toEqual([
      ["Table 01", 2],
      ["Table 02", 0],
      ["Window", 0],
      ["Packaging", 0],
    ]);
    const wide = await scansByPlacement(db, users.starter.id, src.starter, "2026-10-01", "2026-11-30");
    expect(wide.reduce((n, r) => n + r.scans, 0)).toBe(4);
    expect(await scansByPlacement(db, users.other.id, src.starter, "2026-10-01", "2026-11-30")).toEqual([]);
  });
});
