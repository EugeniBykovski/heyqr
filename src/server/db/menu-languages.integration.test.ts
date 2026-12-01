/**
 * HEY-216 on real PostgreSQL: languages and allergen info save to the draft one change at a time (never overwriting
 * other draft edits), guests get only published languages and text, a later draft stays private, allergen info stays
 * on the dish id across languages and scheduled menus, sold-out dishes stay hidden in every language, and publishing
 * the tools on a live code needs the plan. Runs with `pnpm test:db` (TEST_DATABASE_URL to a "_test" database).
 */
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { menuLanguagesOf, type MenuContent } from "../../entities/qr";
import { resolveShortLink } from "../billing/access";
import { guestMenuAt, publishHosted, saveHostedDraft } from "../qr/hosted";
import { setDishAvailability, soldOutIds } from "../qr/menu-availability";
import { saveMenuLanguages } from "../qr/menu-languages";
import { newId } from "./ids";
import { runMigrations } from "./migrator";
import * as schema from "./schema";

vi.mock("server-only", () => ({}));

const url = process.env.TEST_DATABASE_URL;
const allow = async () => true;
const deny = async () => false;
const dish = (id: string, name: string, desc = "") => ({ id, name, desc, price: "9.00", photo: null });
const base: MenuContent = {
  type: "menu",
  v: 1,
  name: "Little Fern Café",
  note: "",
  currency: "USD",
  sections: [
    {
      id: "br",
      name: "Breakfast",
      dishes: [dish("toast", "Fern toast", "Sourdough"), dish("oats", "Overnight oats"), dish("bowl", "Fruit bowl")],
    },
  ],
  schedule: {
    timeZone: "UTC",
    mainName: "All day",
    defaultMenu: "lunch",
    variants: [
      {
        id: "lunch",
        name: "Lunch",
        sections: [{ id: "lu", name: "Lunch", dishes: [dish("toast", "Fern toast", "Sourdough"), dish("soup", "Green soup")] }],
      },
    ],
    rules: [],
  },
};

describe.skipIf(!url)("Hosted Menu languages and allergens (HEY-216, real PostgreSQL)", { timeout: 30_000 }, () => {
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  const tag = newId().slice(0, 8);
  const owner = { id: `ml-o-${tag}`, name: "Ana", email: `ml-o-${tag}@example.com` };
  const other = { id: `ml-x-${tag}`, name: "Bo", email: `ml-x-${tag}@example.com` };
  const code = `ml-${tag}`;
  const short = `ml${tag.slice(0, 6)}`;
  const guest = async (lang: Parameters<typeof guestMenuAt>[3]) => {
    const a = await resolveShortLink(db, short);
    if (a.kind !== "hosted" || a.page.content.type !== "menu") throw new Error("not hosted");
    return { languages: menuLanguagesOf(a.page.content), ...guestMenuAt(a.page.content, new Date(), await soldOutIds(db, code), lang) };
  };

  beforeAll(async () => {
    await runMigrations(url as string);
    pool = new Pool({ connectionString: url, max: 4 });
    db = drizzle(pool, { schema, casing: "snake_case" });
    await db.insert(schema.user).values([owner, other]).onConflictDoNothing();
    await db.insert(schema.subscription).values({
      id: `ml-sub-${tag}`,
      userId: owner.id,
      stripeSubscriptionId: `sub_ml_${tag}`,
      stripePriceId: "price_ml",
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
      content: base,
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

  it("an existing menu has no languages and no allergen info", async () => {
    const g = await guest(null);
    expect(g.languages).toEqual([]);
    expect(g.content.sections[0]?.dishes.every((d) => !d.allergens)).toBe(true);
  });

  it("saves one change at a time to the draft, never overwriting the editor's other edits; owner only", async () => {
    await saveHostedDraft(db, null, owner.id, code, { ...base, note: "Edited in the menu editor" }, newId);
    expect((await saveMenuLanguages(db, owner.id, code, { kind: "translation", lang: "es", translation: { live: true } })).ok).toBe(false); // no default yet
    expect((await saveMenuLanguages(db, owner.id, code, { kind: "lang", lang: "en" })).ok).toBe(true);
    const es = await saveMenuLanguages(db, owner.id, code, {
      kind: "translation",
      lang: "es",
      translation: {
        live: true,
        name: "Café Little Fern",
        sections: { br: "Desayuno", lu: "Almuerzo" },
        menus: { lunch: "Almuerzo" },
        dishes: { toast: { name: "Tostada Fern" } },
      },
    });
    expect(es.ok && es.content.note).toBe("Edited in the menu editor");
    await saveMenuLanguages(db, owner.id, code, { kind: "translation", lang: "pl", translation: { live: false, name: "Kawiarnia" } });
    const a = await saveMenuLanguages(db, owner.id, code, {
      kind: "allergens",
      dishId: "toast",
      allergens: { contains: ["gluten"], complete: true },
    });
    // The same dish id in the scheduled menu gets the same information.
    expect(a.ok && a.content.schedule?.variants[0]?.sections[0]?.dishes[0]?.allergens).toEqual({ contains: ["gluten"], complete: true });
    expect((await saveMenuLanguages(db, owner.id, code, { kind: "translation", lang: "en", translation: { live: true } })).ok).toBe(false); // the default
    expect((await saveMenuLanguages(db, owner.id, code, { kind: "allergens", dishId: "nope", allergens: null })).ok).toBe(false);
    expect(await saveMenuLanguages(db, other.id, code, { kind: "lang", lang: "de" })).toEqual({ ok: false, error: "not_found" });
  });

  it("guests see nothing of it until it's published; then only live languages, with field fallback", async () => {
    expect((await guest("es")).languages).toEqual([]); // draft only
    expect(await publishHosted(db, owner.id, code, new Date(), deny)).toEqual({ ok: false, error: "plan_required" });
    expect((await publishHosted(db, owner.id, code, new Date(), allow)).ok).toBe(true);
    const es = await guest("es");
    expect(es.languages).toEqual(["en", "es"]); // Polish isn't live
    expect(es.current?.name).toBe("Almuerzo");
    expect(es.content.name).toBe("Café Little Fern");
    expect(es.content.sections[0]?.dishes.map((d) => [d.name, d.desc])).toEqual([
      ["Tostada Fern", "Sourdough"], // description not translated: the default's
      ["Green soup", ""],
    ]);
    expect(es.content.sections[0]?.dishes[0]?.allergens).toEqual({ contains: ["gluten"], complete: true });
    expect(JSON.stringify(es.content)).not.toContain("Kawiarnia"); // no other language's text reaches the guest
  });

  it("a later draft stays private; sold-out dishes stay hidden in every language", async () => {
    await saveMenuLanguages(db, owner.id, code, {
      kind: "translation",
      lang: "es",
      translation: {
        live: true,
        name: "Borrador privado",
        sections: { br: "Desayuno", lu: "Almuerzo" },
        menus: { lunch: "Almuerzo" },
        dishes: { toast: { name: "Tostada Fern" } },
      },
    });
    expect((await guest("es")).content.name).toBe("Café Little Fern");
    await setDishAvailability(db, owner.id, code, "toast", true, allow);
    for (const l of ["en", "es"] as const) expect((await guest(l)).content.sections[0]?.dishes.map((d) => d.id)).toEqual(["soup"]);
    await setDishAvailability(db, owner.id, code, "toast", false, allow);
  });
});
