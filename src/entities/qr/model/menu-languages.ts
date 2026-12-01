/*
 * HEY-216 Hosted Menu languages and allergens (design "Café Kit · Menu operations", HEY-216 · 1–4 and the guest menu).
 *
 * Languages
 * - `lang` is the language the owner wrote the menu in (the default). Translations are entered by the owner, per
 *   language, keyed by the stable ids of the menu, its sections, scheduled menus and dishes; a missing field shows the
 *   default menu's text. A language is offered to guests only when it's marked `live` in the published version.
 * - A menu without `lang` is a single-language menu exactly as before (no switcher, the page in the guest's language).
 *
 * Allergens
 * - Per dish, attached to the dish (so to its id) and shared by every language: the allergens it contains, whether that
 *   list is complete ("these are all of them"), and the owner's explicit confirmation of exactly this information.
 * - No info, or an empty list that isn't complete, means unknown. "Verified by the venue" shows only while the
 *   confirmation matches the current list (any change makes it stale).
 * - A guest's filter hides a dish that lists a selected allergen, and also every dish whose information can't answer
 *   the question (unknown, or a partial list without the allergen). Results describe the venue's declared information
 *   only: never "safe" or "allergen-free".
 */
import type { MenuContent, MenuDish, MenuSection } from "./hosted";

/** The 21 HeyQR locales (the same codes and order as `src/i18n/locales.ts`; a unit test keeps them equal). */
export const MENU_LANGUAGES = [
  "en",
  "es",
  "zh",
  "hi",
  "ar",
  "pt",
  "fr",
  "de",
  "ru",
  "ja",
  "ko",
  "it",
  "tr",
  "id",
  "vi",
  "pl",
  "uk",
  "be",
  "nl",
  "th",
  "sv",
] as const;
export type MenuLanguage = (typeof MENU_LANGUAGES)[number];
export const isMenuLanguage = (s: string): s is MenuLanguage => (MENU_LANGUAGES as readonly string[]).includes(s);

/** Design: the structured options of the allergen filter and the owner's editor. */
export const MENU_ALLERGENS = ["gluten", "milk", "eggs", "treeNuts", "soy", "sesame", "mustard", "sulphites"] as const;
export type MenuAllergen = (typeof MENU_ALLERGENS)[number];

export type DishAllergens = {
  /** The allergens the venue says the dish contains. */
  contains: MenuAllergen[];
  /** The list is complete: the dish contains none of the other options. False: at least these (partial). */
  complete: boolean;
  /** The owner's confirmation of exactly this information (`allergenSignature`); stale once the list changes. */
  verified?: string;
};

export type DishText = { name?: string; desc?: string };
export type MenuTranslation = {
  /** Offered to guests once published. */
  live: boolean;
  name?: string;
  note?: string;
  /** HEY-214: the main menu's name in a schedule, and each scheduled menu's name by its id. */
  mainName?: string;
  menus?: Record<string, string>;
  sections?: Record<string, string>;
  dishes?: Record<string, DishText>;
};
export type MenuTranslations = Partial<Record<MenuLanguage, MenuTranslation>>;

/* ── Allergens ─────────────────────────────────────────────────────────────────────────────────────────────── */

const canonical = (list: readonly string[]) => MENU_ALLERGENS.filter((a) => list.includes(a));

/** What the owner confirms when verifying: the sorted list and whether it's complete. */
export const allergenSignature = (info: Pick<DishAllergens, "contains" | "complete">) =>
  `${info.complete ? "all" : "some"}:${canonical(info.contains).join(",")}`;

export type AllergenStatus =
  | { kind: "unknown" }
  /** `complete` false: a partial list ("contains at least"). */
  | { kind: "declared"; contains: MenuAllergen[]; complete: boolean; verified: boolean };

export function allergenStatus(dish: Pick<MenuDish, "allergens">): AllergenStatus {
  const a = dish.allergens;
  if (!a || (!a.complete && a.contains.length === 0)) return { kind: "unknown" };
  return { kind: "declared", contains: canonical(a.contains), complete: a.complete, verified: a.verified === allergenSignature(a) };
}

export type AllergenVerdict = "shown" | "excluded" | "unknown";

/**
 * A dish under a guest's filter: shown, excluded (it lists a selected allergen), or unknown (its information can't
 * answer: none given, or a partial list that doesn't mention the selected allergens). No filter: always shown.
 */
export function allergenVerdict(dish: Pick<MenuDish, "allergens">, without: readonly MenuAllergen[]): AllergenVerdict {
  if (!without.length) return "shown";
  const s = allergenStatus(dish);
  if (s.kind === "unknown") return "unknown";
  if (without.some((a) => s.contains.includes(a))) return "excluded";
  return s.complete ? "shown" : "unknown";
}

/* ── Translations ──────────────────────────────────────────────────────────────────────────────────────────── */

type Field = { key: string; source: string };

/**
 * Every translatable text of a menu, once per stable id (a dish in several scheduled menus is one dish): the menu's
 * name and note, the schedule's menu names, section names, dish names and descriptions. Empty source text isn't
 * counted (nothing to translate).
 */
export function translatableFields(content: MenuContent): Field[] {
  const out = new Map<string, string>();
  const add = (key: string, source: string) => {
    if (source.trim() && !out.has(key)) out.set(key, source);
  };
  add("name", content.name);
  add("note", content.note);
  const sections = (list: MenuSection[]) =>
    list.forEach((s) => {
      add(`section:${s.id}`, s.name);
      s.dishes.forEach((d) => {
        add(`dish:${d.id}:name`, d.name);
        add(`dish:${d.id}:desc`, d.desc);
      });
    });
  if (content.schedule) {
    add("mainName", content.schedule.mainName);
    content.schedule.variants.forEach((v) => add(`menu:${v.id}`, v.name));
  }
  sections(content.sections);
  content.schedule?.variants.forEach((v) => sections(v.sections));
  return [...out].map(([key, source]) => ({ key, source }));
}

/** A translation's text for a field key (`translatableFields`), or "" when it isn't translated. */
export function translatedField(t: MenuTranslation | undefined, key: string): string {
  if (!t) return "";
  const [kind, id, part] = key.split(":");
  const text = (() => {
    switch (kind) {
      case "name":
        return t.name;
      case "note":
        return t.note;
      case "mainName":
        return t.mainName;
      case "menu":
        return id ? t.menus?.[id] : undefined;
      case "section":
        return id ? t.sections?.[id] : undefined;
      case "dish":
        return id ? (part === "desc" ? t.dishes?.[id]?.desc : t.dishes?.[id]?.name) : undefined;
      default:
        return undefined;
    }
  })();
  return text?.trim() ? text : "";
}

/** Sets one field of a translation (empty text removes it), returning a new translation. */
export function withTranslatedField(t: MenuTranslation, key: string, value: string): MenuTranslation {
  const [kind, id = "", part] = key.split(":");
  const v = value.trim() ? value : undefined;
  const rec = (r: Record<string, string> | undefined) => {
    const next = { ...r };
    if (v === undefined) delete next[id];
    else next[id] = v;
    return next;
  };
  switch (kind) {
    case "name":
      return { ...t, name: v };
    case "note":
      return { ...t, note: v };
    case "mainName":
      return { ...t, mainName: v };
    case "menu":
      return { ...t, menus: rec(t.menus) };
    case "section":
      return { ...t, sections: rec(t.sections) };
    case "dish": {
      const dishes = { ...t.dishes };
      const d = { ...dishes[id], [part === "desc" ? "desc" : "name"]: v };
      if (!d.name && !d.desc) delete dishes[id];
      else dishes[id] = d;
      return { ...t, dishes };
    }
    default:
      return t;
  }
}

/** Translation coverage of a language: translated fields over the menu's translatable fields (owner's indicator). */
export function translationCoverage(content: MenuContent, lang: MenuLanguage): { done: number; total: number; percent: number } {
  const fields = translatableFields(content);
  const t = content.translations?.[lang];
  const done = fields.filter((f) => translatedField(t, f.key)).length;
  const total = fields.length;
  return { done, total, percent: total ? Math.floor((done / total) * 100) : 0 };
}

/** The languages guests can open (the published version's): the default first, then each live translation. */
export function menuLanguagesOf(content: MenuContent): MenuLanguage[] {
  if (!content.lang) return [];
  const live = MENU_LANGUAGES.filter((l) => l !== content.lang && content.translations?.[l]?.live);
  return [content.lang, ...live];
}

/**
 * The menu in a language: every translated text in place of the default's, by id; untranslated fields keep the
 * default's text. The translations themselves are left out (unpublished or other languages never reach a guest).
 */
export function localizeMenu(content: MenuContent, lang: MenuLanguage | null): MenuContent {
  const rest: MenuContent = { ...content };
  delete rest.translations;
  const t = lang && lang !== content.lang ? content.translations?.[lang] : undefined;
  if (!t) return rest;
  const or = (text: string | undefined, fallback: string) => (text?.trim() ? text : fallback);
  const dish = (d: MenuDish): MenuDish => ({ ...d, name: or(t.dishes?.[d.id]?.name, d.name), desc: or(t.dishes?.[d.id]?.desc, d.desc) });
  const sections = (list: MenuSection[]) => list.map((s) => ({ ...s, name: or(t.sections?.[s.id], s.name), dishes: s.dishes.map(dish) }));
  return {
    ...rest,
    name: or(t.name, content.name),
    note: or(t.note, content.note),
    sections: sections(content.sections),
    ...(content.schedule
      ? {
          schedule: {
            ...content.schedule,
            mainName: or(t.mainName, content.schedule.mainName),
            variants: content.schedule.variants.map((v) => ({ ...v, name: or(t.menus?.[v.id], v.name), sections: sections(v.sections) })),
          },
        }
      : {}),
  };
}

/* ── The guest's language ──────────────────────────────────────────────────────────────────────────────────── */

/** Accept-Language as an ordered list of tags, highest quality first (ties keep their order). */
export function acceptedLanguages(header: string): string[] {
  return header
    .split(",")
    .map((part, i) => {
      const [tag = "", ...params] = part.trim().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      const quality = q ? Number(q.slice(2)) : 1;
      return { tag: tag.trim().toLowerCase(), q: Number.isFinite(quality) ? quality : 0, i };
    })
    .filter((x) => x.tag && x.tag !== "*" && x.q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i)
    .map((x) => x.tag);
}

const matchTag = (tag: string, among: readonly string[]) =>
  among.find((l) => l.toLowerCase() === tag) ?? among.find((l) => l.toLowerCase() === tag.split("-")[0]);

export type GuestLanguage = {
  lang: MenuLanguage;
  /** Why it isn't the language the guest asked for: their remembered choice or phone language isn't published. */
  fallbackFrom: MenuLanguage | null;
};

/**
 * Design HEY-216 · 1–2: the remembered manual choice if it's still published, else the best match of the browser's
 * languages among the published ones, else the default. `fallbackFrom` names a remembered or preferred HeyQR language
 * that isn't published, for the "Polski isn't available yet. Showing English." note.
 */
export function pickGuestLanguage(published: readonly MenuLanguage[], remembered: string | null, accept: string): GuestLanguage | null {
  const [first] = published;
  if (!first) return null;
  if (remembered && (published as readonly string[]).includes(remembered)) return { lang: remembered as MenuLanguage, fallbackFrom: null };
  const wanted = acceptedLanguages(accept);
  const match = wanted.map((w) => matchTag(w, published)).find(Boolean) as MenuLanguage | undefined;
  // The language the guest would read first: their remembered choice, or their top HeyQR language.
  const top = remembered && isMenuLanguage(remembered) ? remembered : wanted.map((w) => matchTag(w, MENU_LANGUAGES)).find(Boolean);
  const lang = match ?? first;
  return { lang, fallbackFrom: top && top !== lang ? (top as MenuLanguage) : null };
}

/** The cookie that remembers a guest's manual language choice, per menu (its short code). */
export const menuLanguageCookie = (shortCode: string) => `hq_menu_lang_${shortCode}`;
