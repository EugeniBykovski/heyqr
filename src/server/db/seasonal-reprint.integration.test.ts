/**
 * HEY-218 seasonal reprints on real PostgreSQL: applying a season saves the launch design first and the season as the
 * next revision; the kit's three layouts and every placement's copies get the new design while the QR records (content,
 * model, short links, destinations, status, payment) and their scans stay exactly as they were; the same request key
 * (also twice at once) gives one revision; the season the kit already shows makes nothing new; the owner's own edits
 * between reprints are kept; a Hosted Menu's content and published versions are untouched; another account's kit is
 * never found. Runs with `pnpm test:db` (TEST_DATABASE_URL to a "_test" database).
 */
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_KIT_BRAND, kitDesigns } from "../../entities/cafe-kit/model/pieces";
import { seasonDesigns } from "../../entities/cafe-kit/model/seasons";
import { designSettingsOf } from "../../entities/qr/model/design-schema";
import { designToLayout } from "../../entities/qr/model/design";
import { sampleHostedContent } from "../../entities/qr/model/hosted";
import { activateDynamicCode } from "../billing/allowances";
import { kitLayouts, saveKitMenu, startLinkKit, startMenuKit } from "../cafe-kit/kit";
import { applySeason, kitRevision, kitRevisions, totalScans } from "../cafe-kit/revisions";
import { createPlacements } from "../placements/placements";
import { incrementScan } from "../qr/scans";
import { updateLayoutDesign } from "../qr/update-layout";
import { newId, newShortCode } from "./ids";
import { runMigrations } from "./migrator";
import * as schema from "./schema";

vi.mock("server-only", () => ({}));

const url = process.env.TEST_DATABASE_URL;
const captions = { tableTent: "Scan for the menu\n{venue}", windowSticker: "Menu inside", counterCard: "{venue}\nToday’s menu" };
const winterWords = { tableTent: "Warm drinks inside\n{venue}", windowSticker: "Warm menu", counterCard: "{venue}\nWarm drinks inside" };
const springWords = { tableTent: "Spring menu inside\n{venue}", windowSticker: "Spring menu", counterCard: "{venue}\nSpring menu inside" };
const names = { tableTent: "Table tent", windowSticker: "Window sticker", counterCard: "Counter card" };
const venue = "Little Fern Café";
const launch = kitDesigns({ brand: DEFAULT_KIT_BRAND, venue, captions, fallback: captions, model: "dynamic" });
const winter = seasonDesigns({
  season: "winter",
  logo: { kind: "none" },
  venue,
  captions: winterWords,
  fallback: winterWords,
  model: "dynamic",
});
const spring = seasonDesigns({
  season: "spring",
  logo: { kind: "none" },
  venue,
  captions: springWords,
  fallback: springWords,
  model: "dynamic",
});
const encoded = (qr: { shortCode: string | null }) => `https://hqr.test/r/${qr.shortCode ?? "preview"}`;
function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("expected a value");
  return value;
}

describe.skipIf(!url)("Café Kit seasonal reprints (HEY-218, real PostgreSQL)", { timeout: 60_000 }, () => {
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  const tag = newId().slice(0, 8);
  const owner = { id: `sr-o-${tag}`, name: "Ana", email: `sr-o-${tag}@example.com` };
  const other = { id: `sr-x-${tag}`, name: "Bo", email: `sr-x-${tag}@example.com` };
  let kitId = "";
  let qrId = "";
  let placementIds: string[] = [];
  const apply = (season: "winter" | "spring", requestKey: string, userId = owner.id, kit = kitId) =>
    applySeason(db, userId, kit, { season, designs: season === "winter" ? winter : spring, requestKey }, encoded);
  const snapshot = async (ids: string[]) =>
    db
      .select({
        id: schema.qrCode.id,
        content: schema.qrCode.content,
        model: schema.qrCode.model,
        status: schema.qrCode.status,
        shortCode: schema.qrCode.shortCode,
        destination: schema.qrCode.destination,
        purchasedAt: schema.qrCode.purchasedAt,
        printPackAt: schema.qrCode.printPackAt,
      })
      .from(schema.qrCode)
      .where(inArray(schema.qrCode.id, ids))
      .orderBy(schema.qrCode.id);

  beforeAll(async () => {
    await runMigrations(url as string);
    pool = new Pool({ connectionString: url, max: 6 });
    db = drizzle(pool, { schema, casing: "snake_case" });
    await db.insert(schema.user).values([owner, other]).onConflictDoNothing();
    await db.insert(schema.subscription).values({
      id: `sr-sub-${tag}`,
      userId: owner.id,
      stripeSubscriptionId: `sub_sr_${tag}`,
      stripePriceId: "price_sr",
      status: "active",
      activeCodeLimit: 10,
      plan: "studio",
      currentPeriodStart: new Date(Date.now() - 86_400_000),
      currentPeriodEnd: new Date(Date.now() + 20 * 86_400_000),
      cancelAtPeriodEnd: false,
    });
    const r = await startLinkKit(
      db,
      owner.id,
      { url: "littlefern.coffee/menu", venue, startKey: `sr-${tag}`, designs: launch, names },
      { newId },
    );
    if (!r.ok) throw new Error("kit not started");
    kitId = r.kitId;
    qrId = r.qrCodeId;
    expect((await activateDynamicCode(db, owner.id, qrId, newShortCode)).ok).toBe(true);
    const p = await createPlacements(
      db,
      { userId: owner.id, sourceQrCodeId: qrId, names: ["Table 01", "Window"], idempotencyKey: `sr-pl-${tag}` },
      { newId, newShortCode },
    );
    if (!p.ok) throw new Error("placements not created");
    placementIds = p.codes.map((c) => c.qrCodeId);
    await incrementScan(db, qrId);
    await incrementScan(db, qrId);
    for (const id of placementIds) await incrementScan(db, id);
  });
  afterAll(async () => {
    for (const u of [owner, other]) await db.delete(schema.user).where(eq(schema.user.id, u.id));
    await pool.end();
  });

  it("an existing kit has no revisions before its first reprint (older kits keep working)", async () => {
    expect(await kitRevisions(db, owner.id, kitId)).toEqual([]);
  });

  it("applying Winter keeps the launch design as rev 1 and saves Winter as rev 2 on the same QR records", async () => {
    const before = await snapshot([qrId, ...placementIds]);
    const layoutsBefore = await kitLayouts(db, qrId);
    const scansBefore = await totalScans(db, owner.id, [qrId, ...placementIds]);
    const r = await apply("winter", `w1-${tag}`);
    expect(r).toEqual({ ok: true, number: 2, created: true });
    const revs = await kitRevisions(db, owner.id, kitId);
    expect(revs.map((x) => [x.number, x.label])).toEqual([
      [2, "winter"],
      [1, "launch"],
    ]);
    // rev 1 is exactly what the pieces were; rev 2 exactly what they are now.
    expect(must(revs[1]).pieces.map((p) => p.design)).toEqual(layoutsBefore.map((l) => l.design));
    const layoutsAfter = await kitLayouts(db, qrId);
    expect(must(revs[0]).pieces.map((p) => p.design)).toEqual(layoutsAfter.map((l) => l.design));
    // Same layout rows (ids, names, order), new design: leaf shapes and Winter's colours.
    expect(layoutsAfter.map((l) => [l.id, l.name, l.sortOrder])).toEqual(layoutsBefore.map((l) => [l.id, l.name, l.sortOrder]));
    expect(layoutsAfter.map((l) => l.design.layout.style.pattern)).toEqual(["leaf", "leaf", "leaf"]);
    expect(must(layoutsAfter[0]).design.layout.colors.fg.toUpperCase()).toBe("#7A2232");
    expect(layoutsAfter.map((l) => l.design.layout)).toEqual(
      [winter.tableTent, winter.windowSticker, winter.counterCard].map((d) => ({ ...designToLayout(d) })),
    );
    expect(layoutsAfter.map((l) => l.design.editor)).toEqual(
      [winter.tableTent, winter.windowSticker, winter.counterCard].map(designSettingsOf),
    );
    // Every placement's copies follow; each placement keeps its own code and link.
    for (const id of placementIds) {
      const copies = await kitLayouts(db, id);
      expect(copies.map((l) => l.design.layout.style.pattern)).toEqual(["leaf", "leaf", "leaf"]);
    }
    // The printed records and the scans: unchanged.
    expect(await snapshot([qrId, ...placementIds])).toEqual(before);
    expect(await totalScans(db, owner.id, [qrId, ...placementIds])).toBe(scansBefore);
    expect(scansBefore).toBe(4);
  });

  it("the same request key, also twice at once, gives the same revision; the same season again makes nothing new", async () => {
    expect(await apply("winter", `w1-${tag}`)).toEqual({ ok: true, number: 2, created: false });
    const [a, b] = await Promise.all([apply("winter", `w2-${tag}`), apply("winter", `w2-${tag}`)]);
    expect([a, b]).toEqual([
      { ok: true, number: 2, created: false },
      { ok: true, number: 2, created: false },
    ]);
    expect(await apply("spring", `w1-${tag}`)).toEqual({ ok: false, error: "key_reused" });
    expect((await kitRevisions(db, owner.id, kitId)).length).toBe(2);
  });

  it("Spring is rev 3; earlier revisions are never changed", async () => {
    const earlier = await kitRevisions(db, owner.id, kitId);
    const [x, y] = await Promise.all([apply("spring", `s1-${tag}`), apply("spring", `s1-${tag}`)]);
    expect([x, y].map((r) => r.ok && r.number)).toEqual([3, 3]);
    const revs = await kitRevisions(db, owner.id, kitId);
    expect(revs.map((r) => [r.number, r.label])).toEqual([
      [3, "spring"],
      [2, "winter"],
      [1, "launch"],
    ]);
    expect(revs.slice(1)).toEqual(earlier);
    expect(must(await kitRevision(db, owner.id, kitId, 1)).pieces.map((p) => p.design.layout.style.pattern)).toEqual([
      "dot",
      "rounded",
      "rounded",
    ]);
  });

  it("the owner's own edit after a reprint is kept as a revision before the next one", async () => {
    const [tent] = await kitLayouts(db, qrId);
    const edited = { ...spring.tableTent, caption: "Edited by the owner" };
    const saved = await updateLayoutDesign(
      db,
      owner.id,
      { qrCodeId: qrId, layoutId: must(tent).id, layout: designToLayout(edited), editor: designSettingsOf(edited) },
      encoded,
    );
    expect(saved.ok).toBe(true);
    expect(await apply("winter", `w3-${tag}`)).toEqual({ ok: true, number: 5, created: true });
    const revs = await kitRevisions(db, owner.id, kitId);
    expect(revs.slice(0, 2).map((r) => [r.number, r.label])).toEqual([
      [5, "winter"],
      [4, "edited"],
    ]);
    expect(must(revs[1]).pieces[0]?.design.layout.caption?.text).toBe("Edited by the owner");
  });

  it("another account's kit is never found or changed", async () => {
    expect(await apply("winter", `x1-${tag}`, other.id)).toEqual({ ok: false, error: "not_found" });
    expect(await kitRevisions(db, other.id, kitId)).toEqual([]);
    expect(await kitRevision(db, other.id, kitId, 1)).toBeNull();
    expect(await totalScans(db, other.id, [qrId])).toBe(0);
  });

  it("a Hosted Menu kit: a design-only change leaves the menu content and its published versions as they were", async () => {
    const start = await startMenuKit(db, owner.id, `sr-m-${tag}`, { newId });
    const menu = sampleHostedContent("menu");
    const saved = await saveKitMenu(db, owner.id, start.kitId, { name: "Menu", content: menu, designs: launch, names });
    if (!saved.ok) throw new Error("menu not saved");
    expect((await activateDynamicCode(db, owner.id, saved.qrCodeId, newShortCode)).ok).toBe(true);
    const versions = async () =>
      db
        .select()
        .from(schema.qrHostedVersion)
        .where(eq(schema.qrHostedVersion.qrCodeId, saved.qrCodeId))
        .orderBy(schema.qrHostedVersion.id);
    const before = { code: await snapshot([saved.qrCodeId]), versions: await versions() };
    const r = await applySeason(db, owner.id, start.kitId, { season: "winter", designs: winter, requestKey: `m1-${tag}` }, encoded);
    expect(r).toEqual({ ok: true, number: 2, created: true });
    expect({ code: await snapshot([saved.qrCodeId]), versions: await versions() }).toEqual(before);
  });
});
