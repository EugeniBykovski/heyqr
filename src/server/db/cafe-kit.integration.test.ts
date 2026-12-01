/**
 * HEY-211 Café Kit records on real PostgreSQL: starting a kit (once per start key, also when two requests race), the
 * three piece layouts on one code, the Hosted Menu path saving one code however often it is published, the forward-only
 * steps, changing kind and link only before the code is live, and ownership. Runs with `pnpm test:db` when
 * TEST_DATABASE_URL points at a "_test" database; skipped otherwise.
 */
import { layoutGeometry } from "@heyqr/qr-core";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_KIT_BRAND, kitDesigns } from "../../entities/cafe-kit/model/pieces";
import { sampleHostedContent } from "../../entities/qr/model/hosted";
import { kitLayouts, kitOf, reachStep, saveKitMenu, setKitLink, setKitModel, startLinkKit, startMenuKit } from "../cafe-kit/kit";
import { newId } from "./ids";
import { runMigrations } from "./migrator";
import * as schema from "./schema";

vi.mock("server-only", () => ({}));

const url = process.env.TEST_DATABASE_URL;
const captions = {
  tableTent: "Scan for the menu\n{venue}",
  windowSticker: "Menu inside",
  counterCard: "{venue}\nToday’s menu, one scan away",
};
const names = { tableTent: "Table tent", windowSticker: "Window sticker", counterCard: "Counter card" };
const designs = (model: "static" | "dynamic" = "dynamic") =>
  kitDesigns({ brand: DEFAULT_KIT_BRAND, venue: "Little Fern Café", captions, fallback: captions, model });
function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("expected a value");
  return value;
}

describe.skipIf(!url)("Café Kit (HEY-211, real PostgreSQL)", () => {
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  const tag = newId().slice(0, 8);
  const owner = { id: `ck-owner-${tag}`, name: "Ana", email: `ck-o-${tag}@example.com` };
  const other = { id: `ck-other-${tag}`, name: "Someone else", email: `ck-x-${tag}@example.com` };
  const link = (startKey: string, userId = owner.id) =>
    startLinkKit(db, userId, { url: "littlefern.coffee/menu", venue: "Little Fern Café", startKey, designs: designs(), names }, { newId });

  beforeAll(async () => {
    await runMigrations(url as string);
    pool = new Pool({ connectionString: url, max: 6 });
    db = drizzle(pool, { schema, casing: "snake_case" });
    await db.insert(schema.user).values([owner, other]).onConflictDoNothing();
  });
  afterAll(async () => {
    await db.delete(schema.user).where(eq(schema.user.id, owner.id));
    await db.delete(schema.user).where(eq(schema.user.id, other.id));
    await pool.end();
  });

  it("an existing link makes one Dynamic code with the three pieces at the handoff's sizes", async () => {
    const r = await link(`k1-${tag}`);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const qr = must(await db.query.qrCode.findFirst({ where: eq(schema.qrCode.id, r.qrCodeId) }));
    expect([qr.model, qr.status, qr.destination, qr.shortCode]).toEqual(["dynamic", "draft", "https://littlefern.coffee/menu", null]);
    const layouts = await kitLayouts(db, r.qrCodeId);
    expect(layouts.map((l) => l.name)).toEqual(["Table tent", "Window sticker", "Counter card"]);
    const sizes = layouts.map((l) => {
      const g = layoutGeometry(l.design.layout);
      return [g.width, g.height];
    });
    expect(sizes).toEqual([
      [100, 140],
      [145.8, 145.8],
      [148, 105],
    ]);
    // One QR: the three pieces are layouts of the same code (one short link, one slot when live).
    expect(new Set(layouts.map((l) => l.qrCodeId))).toEqual(new Set([r.qrCodeId]));
    expect(must(await kitOf(db, owner.id, r.kitId)).step).toBe("brand");
  });

  it("the same start key, even twice at once, gives one kit and one code", async () => {
    const key = `race-${tag}`;
    const [a, b] = await Promise.all([link(key), link(key)]);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.kitId).toBe(b.kitId);
    expect(a.qrCodeId).toBe(b.qrCodeId);
    expect([a.created, b.created].sort()).toEqual([false, true]);
    const again = await link(key);
    expect(again.ok && again.created).toBe(false);
  });

  it("an invalid link stores nothing", async () => {
    const before = (await db.select().from(schema.qrCode).where(eq(schema.qrCode.userId, owner.id))).length;
    const r = await startLinkKit(
      db,
      owner.id,
      { url: "littlefern coffee/menu", venue: "X", startKey: `bad-${tag}`, designs: designs(), names },
      { newId },
    );
    expect(r).toEqual({ ok: false, error: "invalid_url" });
    expect((await db.select().from(schema.qrCode).where(eq(schema.qrCode.userId, owner.id))).length).toBe(before);
  });

  it("the Hosted Menu path saves one menu code for the kit, however often it is published", async () => {
    const { kitId } = await startMenuKit(db, owner.id, `m1-${tag}`, { newId });
    expect((await startMenuKit(db, owner.id, `m1-${tag}`, { newId })).kitId).toBe(kitId);
    const sample = sampleHostedContent("menu");
    if (sample.type !== "menu") throw new Error("menu sample");
    const content = sample;
    const input = { name: "Little Fern Café", content, designs: designs(), names };
    const [a, b] = await Promise.all([saveKitMenu(db, owner.id, kitId, input), saveKitMenu(db, owner.id, kitId, input)]);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.qrCodeId).toBe(b.qrCodeId);
    const edited = await saveKitMenu(db, owner.id, kitId, { ...input, content: { ...content, note: "Now open Sundays" } });
    expect(edited.ok && edited.qrCodeId).toBe(a.qrCodeId);
    const qr = must(await db.query.qrCode.findFirst({ where: eq(schema.qrCode.id, a.qrCodeId) }));
    expect(qr.content.type === "menu" && qr.content.note).toBe("Now open Sundays");
    expect((await kitLayouts(db, a.qrCodeId)).length).toBe(3);
    const kit = must(await kitOf(db, owner.id, kitId));
    expect([kit.qrCodeId, kit.step]).toEqual([a.qrCodeId, "brand"]);
    // A link kit can't take a menu.
    const l = await link(`k2-${tag}`);
    if (l.ok) expect(await saveKitMenu(db, owner.id, l.kitId, input)).toEqual({ ok: false, error: "not_menu" });
  });

  it("steps only move forward", async () => {
    const r = await link(`k3-${tag}`);
    if (!r.ok) throw new Error("kit");
    expect(must(await reachStep(db, owner.id, r.kitId, "review")).step).toBe("review");
    expect(must(await reachStep(db, owner.id, r.kitId, "preview")).step).toBe("review");
  });

  it("kind and link change only before the code is live or bought", async () => {
    const r = await link(`k4-${tag}`);
    if (!r.ok) throw new Error("kit");
    const kit = must(await kitOf(db, owner.id, r.kitId));
    expect((await setKitModel(db, owner.id, kit, "static")).ok).toBe(true);
    let qr = must(await db.query.qrCode.findFirst({ where: eq(schema.qrCode.id, r.qrCodeId) }));
    expect([qr.model, qr.destination]).toEqual(["static", null]);
    expect((await setKitModel(db, owner.id, kit, "dynamic")).ok).toBe(true);
    qr = must(await db.query.qrCode.findFirst({ where: eq(schema.qrCode.id, r.qrCodeId) }));
    expect([qr.model, qr.destination]).toEqual(["dynamic", "https://littlefern.coffee/menu"]);
    expect((await setKitLink(db, owner.id, kit, { url: "littlefern.coffee/spring", venue: "Little Fern" })).ok).toBe(true);
    qr = must(await db.query.qrCode.findFirst({ where: eq(schema.qrCode.id, r.qrCodeId) }));
    expect([qr.destination, qr.name]).toEqual(["https://littlefern.coffee/spring", "Little Fern"]);
    await db
      .update(schema.qrCode)
      .set({ status: "active", shortCode: `ck${tag}`.slice(0, 7) })
      .where(eq(schema.qrCode.id, r.qrCodeId));
    expect((await setKitModel(db, owner.id, kit, "static")).ok).toBe(false);
    expect(await setKitLink(db, owner.id, kit, { url: "littlefern.coffee/other", venue: "Little Fern" })).toEqual({
      ok: false,
      error: "live",
    });
  });

  it("another account never finds, edits or publishes into someone's kit", async () => {
    const r = await link(`k5-${tag}`);
    if (!r.ok) throw new Error("kit");
    expect(await kitOf(db, other.id, r.kitId)).toBeNull();
    expect(await reachStep(db, other.id, r.kitId, "review")).toBeNull();
    const { kitId } = await startMenuKit(db, owner.id, `m2-${tag}`, { newId });
    expect(await saveKitMenu(db, other.id, kitId, { name: "x", content: sampleHostedContent("menu"), designs: designs(), names })).toEqual({
      ok: false,
      error: "not_found",
    });
  });
});
