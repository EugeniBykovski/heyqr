/**
 * HEY-215 one-tap Sold out on real PostgreSQL: available → sold out → hidden from the public answer → restored with all
 * its data; identical retries; concurrent changes to different dishes; drafts stay private and a later publish keeps
 * availability; schedule menus; another account; a live code without a plan. Runs with `pnpm test:db` when
 * TEST_DATABASE_URL points at a "_test" database; skipped otherwise.
 */
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { MenuContent } from "../../entities/qr";
import { resolveShortLink } from "../billing/access";
import { publicHostedContent, publishHosted, saveHostedDraft } from "../qr/hosted";
import { availabilityOf, setDishAvailability, soldOutIds } from "../qr/menu-availability";
import { newId } from "./ids";
import { runMigrations } from "./migrator";
import * as schema from "./schema";

vi.mock("server-only", () => ({}));

const url = process.env.TEST_DATABASE_URL;
const allow = async () => true;
const deny = async () => false;
const dish = (id: string, name: string, extra: Partial<{ desc: string; price: string; photo: string | null }> = {}) => ({
  id,
  name,
  desc: extra.desc ?? `${name} description`,
  price: extra.price ?? "9.00",
  photo: extra.photo ?? null,
});
const menu = (more: Partial<MenuContent> = {}): MenuContent => ({
  type: "menu",
  v: 1,
  name: "Little Fern Café",
  note: "",
  currency: "USD",
  sections: [
    {
      id: "s1",
      name: "Breakfast",
      dishes: [dish("toast", "Fern toast", { desc: "Sourdough, peas", price: "11.00" }), dish("oats", "Overnight oats")],
    },
    { id: "s2", name: "Coffee", dishes: [dish("flat", "Flat white"), dish("flat2", "Flat white", { desc: "Oat milk" })] },
  ],
  ...more,
});

describe.skipIf(!url)("Hosted Menu availability (HEY-215, real PostgreSQL)", () => {
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  const tag = newId().slice(0, 8);
  const owner = { id: `av-owner-${tag}`, name: "Ana", email: `av-o-${tag}@example.com` };
  const other = { id: `av-other-${tag}`, name: "Bo", email: `av-x-${tag}@example.com` };
  const code = `av-${tag}`;
  const short = `av${tag.slice(0, 6)}`;
  const guest = async () => {
    const a = await resolveShortLink(db, short);
    if (a.kind !== "hosted") return [];
    const c = publicHostedContent(a.page.content, short, new Date(), await soldOutIds(db, a.qrCodeId));
    return c.type === "menu" ? c.sections.flatMap((s) => s.dishes) : [];
  };

  beforeAll(async () => {
    await runMigrations(url as string);
    pool = new Pool({ connectionString: url, max: 6 });
    db = drizzle(pool, { schema, casing: "snake_case" });
    await db.insert(schema.user).values([owner, other]).onConflictDoNothing();
    await db.insert(schema.subscription).values({
      id: `av-sub-${tag}`,
      userId: owner.id,
      stripeSubscriptionId: `sub_av_${tag}`,
      stripePriceId: "price_av",
      status: "active",
      activeCodeLimit: 5,
      plan: "starter",
      currentPeriodStart: new Date(Date.now() - 86_400_000),
      currentPeriodEnd: new Date(Date.now() + 20 * 86_400_000),
      cancelAtPeriodEnd: false,
    });
    await db.insert(schema.qrCode).values({
      id: code,
      userId: owner.id,
      name: "Little Fern Café",
      content: menu(),
      model: "dynamic",
      status: "active",
      shortCode: short,
    });
    await publishHosted(db, owner.id, code, new Date(), allow);
  });
  afterAll(async () => {
    for (const u of [owner, other]) await db.delete(schema.user).where(eq(schema.user.id, u.id));
    await pool.end();
  });

  it("existing menus have every dish available", async () => {
    expect((await guest()).map((d) => d.id)).toEqual(["toast", "oats", "flat", "flat2"]);
    expect((await availabilityOf(db, owner.id, code))?.dishes.every((d) => !d.soldOut)).toBe(true);
  });

  it("sold out hides the dish (by id: its same-named twin stays); restoring brings it back with all its data", async () => {
    const before = (await guest()).find((d) => d.id === "toast");
    expect(await setDishAvailability(db, owner.id, code, "toast", true, allow)).toMatchObject({ ok: true, soldOut: true });
    expect(await setDishAvailability(db, owner.id, code, "flat", true, allow)).toMatchObject({ ok: true });
    const hidden = await guest();
    expect(hidden.map((d) => d.id)).toEqual(["oats", "flat2"]);
    expect(await setDishAvailability(db, owner.id, code, "toast", false, allow)).toMatchObject({ ok: true, soldOut: false });
    expect(await setDishAvailability(db, owner.id, code, "flat", false, allow)).toMatchObject({ ok: true });
    const back = await guest();
    expect(back.map((d) => d.id)).toEqual(["toast", "oats", "flat", "flat2"]);
    expect(back.find((d) => d.id === "toast")).toEqual(before);
  });

  it("an identical retry leaves the same result; concurrent changes to different dishes all land", async () => {
    const a = await setDishAvailability(db, owner.id, code, "oats", true, allow);
    const b = await setDishAvailability(db, owner.id, code, "oats", true, allow);
    expect([a.ok && a.soldOut, b.ok && b.soldOut]).toEqual([true, true]);
    await Promise.all([
      setDishAvailability(db, owner.id, code, "toast", true, allow),
      setDishAvailability(db, owner.id, code, "flat", true, allow),
      setDishAvailability(db, owner.id, code, "flat2", true, allow),
      setDishAvailability(db, owner.id, code, "oats", false, allow),
    ]);
    expect([...(await soldOutIds(db, code))].sort()).toEqual(["flat", "flat2", "toast"]);
    await Promise.all(["toast", "flat", "flat2"].map((id) => setDishAvailability(db, owner.id, code, id, false, allow)));
  });

  it("drafts stay private; a later publish keeps a sold-out dish sold out", async () => {
    await setDishAvailability(db, owner.id, code, "oats", true, allow);
    const draft = menu({
      name: "Little Fern Café (draft)",
      sections: [...menu().sections, { id: "s3", name: "New", dishes: [dish("cake", "Carrot cake")] }],
    });
    await saveHostedDraft(db, null, owner.id, code, draft, newId);
    expect((await guest()).map((d) => d.id)).toEqual(["toast", "flat", "flat2"]); // the draft's cake isn't public
    expect((await setDishAvailability(db, owner.id, code, "cake", true, allow)).ok).toBe(false); // not a published dish
    await publishHosted(db, owner.id, code, new Date(), allow);
    expect((await guest()).map((d) => d.id)).toEqual(["toast", "flat", "flat2", "cake"]); // oats still sold out
    await setDishAvailability(db, owner.id, code, "oats", false, allow);
  });

  it("applies to the dishes of scheduled menus too", async () => {
    const schedule = {
      timeZone: "UTC",
      mainName: "All day",
      defaultMenu: "brunch",
      variants: [
        {
          id: "brunch",
          name: "Brunch",
          sections: [{ id: "b", name: "Brunch", dishes: [dish("eggs", "Eggs"), dish("toast", "Fern toast")] }],
        },
      ],
      rules: [],
    };
    await saveHostedDraft(db, null, owner.id, code, menu({ schedule }), newId);
    await publishHosted(db, owner.id, code, new Date(), allow);
    expect((await guest()).map((d) => d.id)).toEqual(["eggs", "toast"]);
    await setDishAvailability(db, owner.id, code, "eggs", true, allow);
    expect((await guest()).map((d) => d.id)).toEqual(["toast"]);
    // The owner's list has each dish once, with every menu it's in.
    const listed = (await availabilityOf(db, owner.id, code))?.dishes ?? [];
    expect(listed.filter((d) => d.id === "toast")).toHaveLength(1);
    expect(listed.find((d) => d.id === "toast")?.menuName).toBe("All day · Brunch");
    // The same id in two menus is one dish: sold out in every menu that has it.
    await setDishAvailability(db, owner.id, code, "toast", true, allow);
    expect(await guest()).toEqual([]);
    await Promise.all(["eggs", "toast"].map((id) => setDishAvailability(db, owner.id, code, id, false, allow)));
  });

  it("only the owner, with a plan on a live code", async () => {
    expect(await setDishAvailability(db, other.id, code, "toast", true, allow)).toEqual({ ok: false, error: "not_found" });
    expect(await availabilityOf(db, other.id, code)).toBeNull();
    expect(await setDishAvailability(db, owner.id, code, "toast", true, deny)).toEqual({ ok: false, error: "plan_required" });
    expect(await soldOutIds(db, code)).toEqual(new Set());
  });
});
