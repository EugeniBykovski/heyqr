import { and, eq, isNull } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { readHostedContent, type MenuContent, type MenuSection } from "../../entities/qr/model/hosted";
import type { DishAllergens, MenuLanguage, MenuTranslation } from "../../entities/qr/model/menu-languages";
import * as schema from "../db/schema";

/*
 * HEY-216: the owner's "Languages & allergens" edits (plain module: the PostgreSQL tests run it). Each save changes one
 * thing in the code's working draft (the default language, one language's translation, or one dish's allergen
 * information) and leaves the rest of the draft as it is, so it never overwrites the menu editor's other changes.
 * Guests see none of it until the owner publishes (the existing draft → publish flow).
 */
type Db = NodePgDatabase<typeof schema>;

export type MenuLanguagesPatch =
  | { kind: "lang"; lang: MenuLanguage }
  | { kind: "translation"; lang: MenuLanguage; translation: MenuTranslation }
  | { kind: "allergens"; dishId: string; allergens: DishAllergens | null };

export type SaveMenuLanguagesResult = { ok: true; content: MenuContent } | { ok: false; error: "not_found" | "invalid" };

function apply(content: MenuContent, patch: MenuLanguagesPatch): MenuContent | null {
  switch (patch.kind) {
    case "lang": {
      // The new default's own translation would be the menu itself: it's dropped.
      const others = { ...content.translations };
      delete others[patch.lang];
      return { ...content, lang: patch.lang, translations: others };
    }
    case "translation":
      if (!content.lang || patch.lang === content.lang) return null;
      return { ...content, translations: { ...content.translations, [patch.lang]: patch.translation } };
    case "allergens": {
      let found = false;
      // The same dish id in several scheduled menus is one dish: every copy gets the same information.
      const sections = (list: MenuSection[]) =>
        list.map((s) => ({
          ...s,
          dishes: s.dishes.map((d) => {
            if (d.id !== patch.dishId) return d;
            found = true;
            const rest = { ...d };
            delete rest.allergens;
            return patch.allergens ? { ...rest, allergens: patch.allergens } : rest;
          }),
        }));
      const next: MenuContent = {
        ...content,
        sections: sections(content.sections),
        ...(content.schedule
          ? {
              schedule: { ...content.schedule, variants: content.schedule.variants.map((v) => ({ ...v, sections: sections(v.sections) })) },
            }
          : {}),
      };
      return found ? next : null;
    }
  }
}

/** Applies one change to the owner's Hosted Menu draft (owner only, Dynamic hosted menus only). Nothing is published. */
export async function saveMenuLanguages(
  db: Db,
  userId: string,
  qrCodeId: string,
  patch: MenuLanguagesPatch,
): Promise<SaveMenuLanguagesResult> {
  return db.transaction(async (tx) => {
    const [qr] = await tx
      .select({ content: schema.qrCode.content, model: schema.qrCode.model })
      .from(schema.qrCode)
      .where(and(eq(schema.qrCode.id, qrCodeId), eq(schema.qrCode.userId, userId), isNull(schema.qrCode.deletedAt)))
      .for("update");
    const draft = qr ? readHostedContent(qr.content) : null;
    if (!qr || qr.model !== "dynamic" || draft?.type !== "menu") return { ok: false, error: "not_found" } as const;
    const changed = apply(draft, patch);
    // The stored shape's limits apply to every change.
    const next = changed ? readHostedContent(changed) : null;
    if (next?.type !== "menu") return { ok: false, error: "invalid" } as const;
    await tx.update(schema.qrCode).set({ content: next }).where(eq(schema.qrCode.id, qrCodeId));
    return { ok: true, content: next } as const;
  });
}

/** HEY-216 / HEY-214: the Hosted Menu tools a live code's plan must cover to publish them. */
export function usesMenuTools(content: MenuContent): boolean {
  const live = Object.values(content.translations ?? {}).some((t) => t.live);
  const allergens = [content.sections, ...(content.schedule?.variants.map((v) => v.sections) ?? [])].some((list) =>
    list.some((s) => s.dishes.some((d) => d.allergens)),
  );
  return Boolean(content.schedule) || (Boolean(content.lang) && live) || allergens;
}
