/**
 * HEY-214 scheduled Hosted Menus on real PostgreSQL: the schedule travels in the menu's draft and publishes with its
 * menus through the existing publishing flow; drafts stay private; the public answer for the same short link follows
 * the venue's clock (10:59 / 11:00, Friday happy hour, no rule); a refused publish leaves the previous version live;
 * a live code without an active Dynamic plan can't publish a schedule; another account can't edit or publish; a menu
 * published before scheduling keeps working. Runs with `pnpm test:db` when TEST_DATABASE_URL points at a "_test"
 * database; skipped otherwise.
 */
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { MenuContent, MenuRule, MenuSchedule } from "../../entities/qr";
import { accessSubscription, resolveShortLink, scansLive, trialFor } from "../billing/access";
import { publicHostedContent, publishHosted, saveHostedDraft, type ScheduleAccess } from "../qr/hosted";
import { newId } from "./ids";
import { runMigrations } from "./migrator";
import * as schema from "./schema";

vi.mock("server-only", () => ({}));

const url = process.env.TEST_DATABASE_URL;
const EVERY: MenuRule["days"] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const sec = (id: string, name: string) => ({
  id,
  name,
  dishes: [{ id: `${id}d`, name: `${name} dish`, desc: "", price: "9.00", photo: null }],
});
const fern: MenuSchedule = {
  timeZone: "America/Los_Angeles",
  mainName: "Lunch",
  defaultMenu: "main",
  variants: [
    { id: "breakfast", name: "Breakfast", sections: [sec("b", "Breakfast")] },
    { id: "happy", name: "Happy Hour", sections: [sec("h", "Happy Hour")] },
  ],
  rules: [
    { id: "hh", enabled: true, days: ["fri"], from: "16:00", to: "19:00", menu: "happy" },
    { id: "bf", enabled: true, days: EVERY, from: "07:00", to: "11:00", menu: "breakfast" },
    { id: "ln", enabled: true, days: EVERY, from: "11:00", to: "21:00", menu: "main" },
  ],
};
const menu = (schedule?: MenuSchedule): MenuContent => ({
  type: "menu",
  v: 1,
  name: "Little Fern Café",
  note: "",
  currency: "USD",
  sections: [sec("l", "Lunch")],
  ...(schedule ? { schedule } : {}),
});
// 2026-12-04 is a Friday; Los Angeles is UTC−8.
const la = (hhmm: string, day = "2026-12-04") => new Date(`${day}T${hhmm}:00-08:00`);
const store = null;

describe.skipIf(!url)("Scheduled Hosted Menu (HEY-214, real PostgreSQL)", () => {
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  const tag = newId().slice(0, 8);
  const owner = { id: `hs-owner-${tag}`, name: "Ana", email: `hs-o-${tag}@example.com` };
  const planless = { id: `hs-free-${tag}`, name: "Bo", email: `hs-f-${tag}@example.com` };
  const other = { id: `hs-other-${tag}`, name: "Cy", email: `hs-x-${tag}@example.com` };
  const access: ScheduleAccess = async (qr) => {
    const [plan, trial] = await Promise.all([accessSubscription(db, qrOwner, new Date()), trialFor(db, qrOwner, new Date())]);
    return scansLive(qr, { plan: Boolean(plan), trial });
  };
  let qrOwner = owner.id;
  const codes = { live: `hs-live-${tag}`, free: `hs-free-${tag}`, draft: `hs-draft-${tag}`, legacy: `hs-old-${tag}` };
  const short = { live: `hl${tag.slice(0, 5)}`, free: `hf${tag.slice(0, 5)}`, legacy: `ho${tag.slice(0, 5)}` };

  const publicAt = async (code: string, at: Date) => {
    const answer = await resolveShortLink(db, code, at);
    if (answer.kind !== "hosted") return answer.kind;
    const c = publicHostedContent(answer.page.content, code, at);
    return c.type === "menu" ? c.sections.map((s) => s.name).join(",") : c.type;
  };

  beforeAll(async () => {
    await runMigrations(url as string);
    pool = new Pool({ connectionString: url, max: 4 });
    db = drizzle(pool, { schema, casing: "snake_case" });
    await db.insert(schema.user).values([owner, planless, other]).onConflictDoNothing();
    await db.insert(schema.subscription).values({
      id: `hs-sub-${tag}`,
      userId: owner.id,
      stripeSubscriptionId: `sub_hs_${tag}`,
      stripePriceId: "price_hs",
      status: "active",
      activeCodeLimit: 5,
      plan: "starter",
      currentPeriodStart: new Date("2026-11-01T00:00:00Z"),
      currentPeriodEnd: new Date("2027-12-31T00:00:00Z"),
      cancelAtPeriodEnd: false,
    });
    const code = (id: string, userId: string, status: "active" | "draft", shortCode: string | null): typeof schema.qrCode.$inferInsert => ({
      id,
      userId,
      name: "Little Fern Café",
      content: menu(),
      model: "dynamic",
      status,
      shortCode,
      destination: null,
    });
    await db
      .insert(schema.qrCode)
      .values([
        code(codes.live, owner.id, "active", short.live),
        code(codes.free, planless.id, "active", short.free),
        code(codes.draft, planless.id, "draft", null),
        code(codes.legacy, owner.id, "active", short.legacy),
      ]);
  });
  afterAll(async () => {
    for (const u of [owner, planless, other]) await db.delete(schema.user).where(eq(schema.user.id, u.id));
    await pool.end();
  });

  it("publishes an unscheduled menu first; a schedule saved as a draft stays private", async () => {
    qrOwner = owner.id;
    expect(await publishHosted(db, owner.id, codes.live, new Date(), access)).toMatchObject({ ok: true, version: 1 });
    expect(await publicAt(short.live, la("09:00"))).toBe("Lunch");
    expect(await saveHostedDraft(db, store, owner.id, codes.live, menu(fern), newId)).toMatchObject({ ok: true });
    // The draft has the schedule; guests still get version 1 (no schedule) at any time.
    expect(await publicAt(short.live, la("09:00"))).toBe("Lunch");
    expect(await publicAt(short.live, la("17:30"))).toBe("Lunch");
  });

  it("publishing switches the live result on the same short link, without another slot", async () => {
    const before = await db.query.qrCode.findFirst({ where: eq(schema.qrCode.id, codes.live) });
    expect(await publishHosted(db, owner.id, codes.live, new Date(), access)).toMatchObject({ ok: true, version: 2, unchanged: false });
    const after = await db.query.qrCode.findFirst({ where: eq(schema.qrCode.id, codes.live) });
    expect([after?.shortCode, after?.status, after?.isTrial]).toEqual([before?.shortCode, before?.status, before?.isTrial]);
    // 10:59 breakfast, 11:00 lunch; Friday 17:30 happy hour beats lunch; Thursday 17:30 lunch; 06:30 no rule → default.
    expect(await publicAt(short.live, la("10:59"))).toBe("Breakfast");
    expect(await publicAt(short.live, la("11:00"))).toBe("Lunch");
    expect(await publicAt(short.live, la("17:30"))).toBe("Happy Hour");
    expect(await publicAt(short.live, la("17:30", "2026-12-03"))).toBe("Lunch");
    expect(await publicAt(short.live, la("06:30"))).toBe("Lunch");
    // The public copy never carries the schedule (other menus, rules).
    const answer = await resolveShortLink(db, short.live, la("17:30"));
    if (answer.kind !== "hosted") throw new Error("hosted");
    expect("schedule" in publicHostedContent(answer.page.content, short.live, la("17:30"))).toBe(false);
  });

  it("a time zone change is private until published, then moves every switch", async () => {
    const warsaw = { ...fern, timeZone: "Europe/Warsaw" };
    await saveHostedDraft(db, store, owner.id, codes.live, menu(warsaw), newId);
    // 2026-12-04 17:30Z: 09:30 in Los Angeles (breakfast), 18:30 in Warsaw (happy hour).
    const at = new Date("2026-12-04T17:30:00Z");
    expect(await publicAt(short.live, at)).toBe("Breakfast");
    expect(await publishHosted(db, owner.id, codes.live, new Date(), access)).toMatchObject({ ok: true, version: 3 });
    expect(await publicAt(short.live, at)).toBe("Happy Hour");
  });

  it("a refused publish (rules) leaves the previous version live", async () => {
    const broken = {
      ...fern,
      timeZone: "Europe/Warsaw",
      rules: [{ ...fern.rules[0], id: "x", days: [] as MenuRule["days"], from: "16:00", to: "19:00", menu: "happy", enabled: true }],
    };
    await saveHostedDraft(db, store, owner.id, codes.live, menu(broken), newId);
    const r = await publishHosted(db, owner.id, codes.live, new Date(), access);
    expect(r).toMatchObject({ ok: false, error: "invalid" });
    expect(await publicAt(short.live, new Date("2026-12-04T17:30:00Z"))).toBe("Happy Hour");
  });

  it("a live code without an active Dynamic plan can't publish a schedule; a code not live yet may store it", async () => {
    qrOwner = planless.id;
    await saveHostedDraft(db, store, planless.id, codes.free, menu(fern), newId);
    expect(await publishHosted(db, planless.id, codes.free, new Date(), access)).toEqual({ ok: false, error: "plan_required" });
    await saveHostedDraft(db, store, planless.id, codes.draft, menu(fern), newId);
    expect(await publishHosted(db, planless.id, codes.draft, new Date(), access)).toMatchObject({ ok: true, version: 1 });
    // Without the checker (no plan information), a live code's schedule is refused too.
    qrOwner = owner.id;
    await saveHostedDraft(db, store, owner.id, codes.live, menu({ ...fern, timeZone: "Europe/Warsaw", mainName: "Lunch menu" }), newId);
    expect(await publishHosted(db, owner.id, codes.live, new Date())).toEqual({ ok: false, error: "plan_required" });
  });

  it("another account can't edit or publish the owner's menu", async () => {
    expect(await saveHostedDraft(db, store, other.id, codes.live, menu(), newId)).toEqual({ ok: false, error: "not_found" });
    expect(await publishHosted(db, other.id, codes.live, new Date(), access)).toEqual({ ok: false, error: "not_found" });
  });

  it("a menu published before scheduling keeps working, all day", async () => {
    qrOwner = owner.id;
    expect(await publishHosted(db, owner.id, codes.legacy)).toMatchObject({ ok: true, version: 1 });
    for (const t of ["06:00", "10:59", "11:00", "17:30", "23:59"]) expect(await publicAt(short.legacy, la(t))).toBe("Lunch");
  });
});
