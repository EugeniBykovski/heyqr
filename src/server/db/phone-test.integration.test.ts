/**
 * HEY-208 "Test on your phone": the attempt lifecycle on real PostgreSQL (its clock decides expiry). Runs with
 * `pnpm test:db` when TEST_DATABASE_URL points at a "_test" database; skipped otherwise.
 */
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  answerAttempt,
  attemptForPreview,
  hashSecret,
  latestAnswer,
  markScanned,
  MAX_ATTEMPTS,
  newSecret,
  startAttempt,
  statusOf,
  type PhoneTestSpecimen,
} from "../phone-test/attempts";
import { incrementScan } from "../qr/scans";
import { newId } from "./ids";
import { runMigrations } from "./migrator";
import * as schema from "./schema";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("phone test attempts (HEY-208, real PostgreSQL)", () => {
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  const owner = { id: `pt-owner-${newId()}`, name: "Phone test owner", email: `pt-${newId()}@example.com` };
  const other = { id: `pt-other-${newId()}`, name: "Someone else", email: `pt-${newId()}@example.com` };
  const qrId = `pt-qr-${newId()}`;
  const layoutId = `pt-layout-${newId()}`;
  const clientHash = `pt-client-${newId()}`;

  const specimen = (over: Partial<PhoneTestSpecimen> = {}): PhoneTestSpecimen => ({
    userId: owner.id,
    qrCodeId: qrId,
    layoutId,
    sample: false,
    clientHash: null,
    revision: "2026-12-01T10:00:00.000Z",
    settings: { scale: 1, bleed: 3, cropMarks: true, profile: "srgb" },
    finishedUm: { width: 100_000, height: 140_000 },
    qrUm: 41_000,
    testModules: 29,
    printModules: 29,
    ecl: "H",
    destination: "https://littlefern.coffee/menu",
    destinationKind: "dynamic",
    ...over,
  });

  /** A started attempt and the secrets only the preview and the phone hold. */
  const start = async (over: Partial<PhoneTestSpecimen> = {}) => {
    const token = newSecret(12);
    const key = newSecret(32);
    const res = await startAttempt(db, specimen(over), { id: newId(), tokenHash: hashSecret(token), pollHash: hashSecret(key) });
    if (!res.ok) throw new Error(res.error);
    return { row: res.row, token, key };
  };
  const statusOfId = async (id: string) => {
    const row = await db.query.phoneTest.findFirst({ where: eq(schema.phoneTest.id, id) });
    const [{ now }] = (await db.execute<{ now: Date }>(sql`select now() as now`)).rows as [{ now: Date }];
    return row ? statusOf(row, new Date(now)) : null;
  };

  beforeAll(async () => {
    await runMigrations(url as string);
    pool = new Pool({ connectionString: url, max: 2 });
    db = drizzle(pool, { schema, casing: "snake_case" });
    await db.insert(schema.user).values([owner, other]).onConflictDoNothing();
    await db.insert(schema.qrCode).values({
      id: qrId,
      userId: owner.id,
      name: "Menu",
      content: { type: "website", url: "https://littlefern.coffee/menu" },
      model: "dynamic",
      status: "active",
      shortCode: `pt${newId().slice(0, 5)}`,
      destination: "https://littlefern.coffee/menu",
    });
    await db.insert(schema.qrLayout).values({
      id: layoutId,
      qrCodeId: qrId,
      name: "Table tent",
      design: { v: 1 } as never,
    });
  });
  afterAll(async () => {
    await db?.delete(schema.phoneTest).where(eq(schema.phoneTest.clientHash, clientHash));
    await db?.delete(schema.user).where(eq(schema.user.id, owner.id));
    await db?.delete(schema.user).where(eq(schema.user.id, other.id));
    await pool?.end();
  });

  it("stores only hashes of the token and the poll key, and expires after 10 minutes on the database clock", async () => {
    const { row, token, key } = await start();
    expect(row.tokenHash).toBe(hashSecret(token));
    expect(row.pollHash).toBe(hashSecret(key));
    expect(JSON.stringify(row)).not.toContain(token);
    expect(JSON.stringify(row)).not.toContain(key);
    expect((row.expiresAt.getTime() - row.createdAt.getTime()) / 1000).toBeCloseTo(600, 0);
    expect(statusOf(row, row.createdAt)).toBe("waiting");
  });

  it("is polled only with its key, and an owner's attempt only by its owner", async () => {
    const { row, key } = await start();
    expect(await attemptForPreview(db, row.id, key, owner.id)).not.toBeNull();
    expect(await attemptForPreview(db, row.id, "wrong", owner.id)).toBeNull();
    expect(await attemptForPreview(db, row.id, key, other.id)).toBeNull();
    expect(await attemptForPreview(db, row.id, key, null)).toBeNull();
  });

  it("goes waiting → scanned on the page's script request, then passed on the explicit answer; repeats change nothing", async () => {
    const { row, token } = await start();
    expect(await markScanned(db, token, "iPhone · Safari")).toBe("scanned");
    // A second "seen" (another tab, a reload) keeps the first device.
    expect(await markScanned(db, token, "Android · Chrome")).toBe("scanned");
    const first = await answerAttempt(db, token, { result: "passed" }, null);
    expect(first).toEqual({ status: "passed", applied: true });
    // A double tap, a retried request, or a different answer afterwards: the first answer stays.
    expect(await answerAttempt(db, token, { result: "passed" }, null)).toEqual({ status: "passed", applied: false });
    expect(await answerAttempt(db, token, { result: "problem", problem: "hard_scan" }, null)).toEqual({ status: "passed", applied: false });
    const stored = await db.query.phoneTest.findFirst({ where: eq(schema.phoneTest.id, row.id) });
    expect(stored).toMatchObject({ status: "passed", device: "iPhone · Safari", problem: null });
  });

  it("concurrent answers settle on exactly one", async () => {
    const { token } = await start();
    const results = await Promise.all([
      answerAttempt(db, token, { result: "passed" }, null),
      answerAttempt(db, token, { result: "problem", problem: "wrong_page" }, null),
      answerAttempt(db, token, { result: "passed" }, null),
    ]);
    expect(results.filter((r) => r?.applied)).toHaveLength(1);
    expect(new Set(results.map((r) => r?.status)).size).toBe(1);
  });

  it("an expired attempt takes no scan and no answer", async () => {
    const { row, token } = await start();
    await db
      .update(schema.phoneTest)
      .set({ expiresAt: sql`now() - interval '1 second'` })
      .where(eq(schema.phoneTest.id, row.id));
    expect(await markScanned(db, token, "iPhone · Safari")).toBe("expired");
    expect(await answerAttempt(db, token, { result: "passed" }, null)).toEqual({ status: "expired", applied: false });
    expect(await statusOfId(row.id)).toBe("expired");
  });

  it("a retry supersedes the waiting attempt, so its late confirmation never passes anything", async () => {
    const old = await start();
    await markScanned(db, old.token, "iPhone · Safari");
    const fresh = await start();
    expect(await statusOfId(old.row.id)).toBe("superseded");
    expect(await answerAttempt(db, old.token, { result: "passed" }, null)).toEqual({ status: "superseded", applied: false });
    expect(await statusOfId(fresh.row.id)).toBe("waiting");
    // An answered attempt is history, not superseded: it stays the layout's latest result until a newer answer.
    await answerAttempt(db, fresh.token, { result: "problem", problem: "hard_scan" }, null);
    await start();
    expect(await statusOfId(fresh.row.id)).toBe("problem");
    expect((await latestAnswer(db, owner.id, layoutId))?.id).toBe(fresh.row.id);
  });

  it("caps attempts per guest address for the public sample", async () => {
    const guest = { userId: null, qrCodeId: null, layoutId: null, sample: true, clientHash, destinationKind: "sample" as const };
    for (let i = 0; i < MAX_ATTEMPTS; i++) await start(guest);
    const res = await startAttempt(db, specimen(guest), { id: newId(), tokenHash: hashSecret(newSecret(12)), pollHash: hashSecret("k") });
    expect(res).toEqual({ ok: false, error: "limited" });
    // A sample attempt is polled with its key alone (Print Preview's signed-out sample).
    const one = await db.query.phoneTest.findFirst({ where: eq(schema.phoneTest.clientHash, clientHash) });
    expect(one?.userId).toBeNull();
  });

  it("never touches the code's scan counter; a production scan still counts", async () => {
    const before = await db.select().from(schema.scanDaily).where(eq(schema.scanDaily.qrCodeId, qrId));
    const { token } = await start();
    await markScanned(db, token, "iPhone · Safari");
    await answerAttempt(db, token, { result: "passed" }, null);
    const after = await db.select().from(schema.scanDaily).where(eq(schema.scanDaily.qrCodeId, qrId));
    expect(after).toEqual(before);
    await incrementScan(db, qrId);
    const counted = await db.select().from(schema.scanDaily).where(eq(schema.scanDaily.qrCodeId, qrId));
    expect(counted.reduce((n, r) => n + r.count, 0)).toBe(before.reduce((n, r) => n + r.count, 0) + 1);
  });
});
