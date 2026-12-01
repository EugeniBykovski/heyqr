"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { MENU_ALLERGENS, MENU_LANGUAGES, type DishAllergens, type MenuContent, type MenuTranslation } from "@/entities/qr";
import { requireUser } from "../auth";
import { db } from "../db";
import { saveMenuLanguages, type MenuLanguagesPatch } from "../qr/menu-languages";
import { guard, type ActionResult } from "./result";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const lang = z.enum(MENU_LANGUAGES);
// The translation's own shape is checked with the whole draft (the stored schema); here only its envelope.
const patch = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("lang"), lang }),
  z.object({ kind: z.literal("translation"), lang, translation: z.looseObject({ live: z.boolean() }) }),
  z.object({
    kind: z.literal("allergens"),
    dishId: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
    allergens: z
      .object({
        contains: z.array(z.enum(MENU_ALLERGENS)).max(MENU_ALLERGENS.length),
        complete: z.boolean(),
        verified: z.string().max(200).optional(),
      })
      .nullable(),
  }),
]);

/**
 * HEY-216 "Languages & allergens": saves one change to the owner's Hosted Menu draft (the default language, one
 * language's translation, or one dish's allergen information). Guests see it once the owner publishes.
 */
export async function saveMenuLanguagesAction(qrCodeId: string, change: unknown): Promise<ActionResult<{ content: MenuContent }>> {
  return guard(async () => {
    const user = await requireUser();
    const qr = id.safeParse(qrCodeId);
    const p = patch.safeParse(change);
    if (!qr.success || !p.success) return { ok: false, error: "invalid" };
    const value: MenuLanguagesPatch =
      p.data.kind === "translation"
        ? { kind: "translation", lang: p.data.lang, translation: p.data.translation as MenuTranslation }
        : p.data.kind === "allergens"
          ? { kind: "allergens", dishId: p.data.dishId, allergens: p.data.allergens as DishAllergens | null }
          : p.data;
    const r = await saveMenuLanguages(db, user.id, qr.data, value);
    if (!r.ok) return { ok: false, error: r.error === "not_found" ? "not_found" : "invalid" };
    revalidatePath(`/[locale]/dashboard/qr/${qr.data}`, "page");
    revalidatePath(`/[locale]/dashboard/qr/${qr.data}/languages`, "page");
    return { ok: true, data: { content: r.content } };
  });
}
