import { describe, expect, it } from "vitest";
import { LOCALE_CODES } from "@/i18n/locales";
import { readHostedContent, scheduledMenuAt, withoutSoldOut, type MenuContent, type MenuDish } from "./hosted";
import {
  acceptedLanguages,
  allergenSignature,
  allergenStatus,
  allergenVerdict,
  localizeMenu,
  MENU_LANGUAGES,
  menuLanguagesOf,
  pickGuestLanguage,
  translatableFields,
  translationCoverage,
  withTranslatedField,
} from "./menu-languages";

const dish = (id: string, name: string, desc: string, allergens?: MenuDish["allergens"]): MenuDish => ({
  id,
  name,
  desc,
  price: "9.00",
  photo: null,
  ...(allergens ? { allergens } : {}),
});

const menu: MenuContent = {
  type: "menu",
  v: 1,
  name: "Little Fern Café",
  note: "Kitchen open 8–15",
  currency: "USD",
  lang: "en",
  sections: [
    {
      id: "br",
      name: "Breakfast",
      dishes: [
        dish("toast", "Fern toast", "Sourdough, peas", { contains: ["gluten"], complete: true }),
        dish("bowl", "Fruit bowl", "Seasonal fruit", { contains: [], complete: true, verified: "all:" }),
        dish("oats", "Overnight oats", "Oat milk", { contains: ["gluten"], complete: false }),
        dish("croissant", "Almond croissant", ""),
      ],
    },
  ],
  schedule: {
    timeZone: "UTC",
    mainName: "All day",
    defaultMenu: "main",
    variants: [
      { id: "lunch", name: "Lunch", sections: [{ id: "lu", name: "Lunch", dishes: [dish("toast", "Fern toast", "Sourdough, peas")] }] },
    ],
    rules: [],
  },
  translations: {
    es: {
      live: true,
      name: "Café Little Fern",
      sections: { br: "Desayuno", lu: "Almuerzo" },
      menus: { lunch: "Almuerzo" },
      dishes: { toast: { name: "Tostada Fern", desc: "Masa madre, guisantes" }, bowl: { name: "Bol de fruta" } },
    },
    pl: { live: false, name: "Kawiarnia" },
  },
};

describe("HEY-216 menu languages", () => {
  it("uses the 21 HeyQR locales", () => {
    expect([...MENU_LANGUAGES]).toEqual(LOCALE_CODES);
  });

  it("stores languages and allergens, and old menus still read", () => {
    expect(readHostedContent(menu)).not.toBeNull();
    const old: MenuContent = { ...menu };
    delete old.lang;
    delete old.translations;
    expect(readHostedContent({ ...old, sections: [{ id: "s", name: "S", dishes: [dish("d", "D", "")] }] })).not.toBeNull();
    expect(readHostedContent({ ...menu, translations: { xx: { live: true } } })).toBeNull();
    expect(
      readHostedContent({
        ...menu,
        sections: [{ id: "s", name: "S", dishes: [{ ...dish("d", "D", ""), allergens: { contains: ["peanut"], complete: true } }] }],
      }),
    ).toBeNull();
  });

  it("offers the default and live languages only", () => {
    expect(menuLanguagesOf(menu)).toEqual(["en", "es"]);
    expect(menuLanguagesOf({ ...menu, lang: undefined })).toEqual([]);
  });

  it("localizes by id with field-level fallback and drops every translation from the guest copy", () => {
    const es = localizeMenu(menu, "es");
    expect(es.translations).toBeUndefined();
    expect(es.name).toBe("Café Little Fern");
    expect(es.note).toBe("Kitchen open 8–15"); // not translated: the default's text
    expect(es.sections[0]?.name).toBe("Desayuno");
    expect(es.sections[0]?.dishes.map((d) => [d.name, d.desc])).toEqual([
      ["Tostada Fern", "Masa madre, guisantes"],
      ["Bol de fruta", "Seasonal fruit"],
      ["Overnight oats", "Oat milk"],
      ["Almond croissant", ""],
    ]);
    expect(es.sections[0]?.dishes[0]?.allergens).toEqual({ contains: ["gluten"], complete: true }); // attached to the dish
    // Scheduled menus translate too (the same dish id, one translation), and availability composes by id.
    const lunch = scheduledMenuAt(withoutSoldOut(es, new Set(["bowl"])), new Date());
    expect(lunch.current?.name).toBe("All day");
    expect(es.schedule?.variants[0]?.name).toBe("Almuerzo");
    expect(es.schedule?.variants[0]?.sections[0]?.dishes[0]?.name).toBe("Tostada Fern");
    expect(localizeMenu(menu, "en").name).toBe("Little Fern Café");
  });

  it("counts coverage per field, once per dish id", () => {
    const fields = translatableFields(menu).map((f) => f.key);
    expect(fields.filter((k) => k === "dish:toast:name")).toHaveLength(1);
    expect(fields).not.toContain("dish:croissant:desc"); // empty source text
    expect(translationCoverage(menu, "es")).toMatchObject({ done: 7, total: fields.length });
    expect(translationCoverage(menu, "fr").percent).toBe(0);
    const t = withTranslatedField({ live: false }, "dish:oats:desc", "Leche de avena");
    expect(t.dishes).toEqual({ oats: { desc: "Leche de avena" } });
    expect(withTranslatedField(t, "dish:oats:desc", " ").dishes).toEqual({});
  });

  it("resolves the guest's language: remembered, then the browser, then the default", () => {
    const pub = ["en", "es", "fr"] as const;
    expect(pickGuestLanguage(pub, "fr", "es-ES,es;q=0.9")).toEqual({ lang: "fr", fallbackFrom: null });
    expect(pickGuestLanguage(pub, null, "pl;q=0.3,es-MX;q=0.8,de;q=0.9")).toEqual({ lang: "es", fallbackFrom: "de" });
    expect(pickGuestLanguage(pub, null, "pl-PL,pl;q=0.9")).toEqual({ lang: "en", fallbackFrom: "pl" });
    expect(pickGuestLanguage(pub, null, "ja-JP,fr;q=0.5")).toEqual({ lang: "fr", fallbackFrom: "ja" });
    expect(pickGuestLanguage(pub, null, "")).toEqual({ lang: "en", fallbackFrom: null });
    // A remembered language that was unpublished since: the browser's match, with the note.
    expect(pickGuestLanguage(pub, "pl", "es")).toEqual({ lang: "es", fallbackFrom: "pl" });
    expect(pickGuestLanguage([], "es", "es")).toBeNull();
    expect(acceptedLanguages("de;q=0.2, *;q=0.1, fr-CA, en;q=0")).toEqual(["fr-ca", "de"]);
  });
});

describe("HEY-216 allergens", () => {
  const [toast, bowl, oats, croissant] = menu.sections[0]?.dishes ?? [];
  it("distinguishes declared, unknown, partial and verified", () => {
    expect(allergenStatus(toast ?? dish("x", "", ""))).toEqual({ kind: "declared", contains: ["gluten"], complete: true, verified: false });
    expect(allergenStatus(bowl ?? dish("x", "", ""))).toMatchObject({ complete: true, verified: true });
    expect(allergenStatus(oats ?? dish("x", "", ""))).toMatchObject({ complete: false });
    expect(allergenStatus(croissant ?? dish("x", "", ""))).toEqual({ kind: "unknown" });
    expect(allergenStatus(dish("e", "", "", { contains: [], complete: false }))).toEqual({ kind: "unknown" }); // empty alone
    // Verification is for exactly the current information.
    const verified = { contains: ["milk" as const], complete: true, verified: allergenSignature({ contains: ["milk"], complete: true }) };
    expect(allergenStatus(dish("v", "", "", verified))).toMatchObject({ verified: true });
    expect(allergenStatus(dish("v", "", "", { ...verified, contains: ["milk", "eggs"] }))).toMatchObject({ verified: false });
  });

  it("filters: excludes listed allergens and leaves out dishes that can't answer", () => {
    const v = (d: MenuDish | undefined, w: Parameters<typeof allergenVerdict>[1]) => allergenVerdict(d ?? dish("x", "", ""), w);
    expect([toast, bowl, oats, croissant].map((d) => v(d, []))).toEqual(["shown", "shown", "shown", "shown"]);
    expect([toast, bowl, oats, croissant].map((d) => v(d, ["gluten"]))).toEqual(["excluded", "shown", "excluded", "unknown"]);
    expect([toast, bowl, oats, croissant].map((d) => v(d, ["milk", "soy"]))).toEqual(["shown", "shown", "unknown", "unknown"]);
  });
});
