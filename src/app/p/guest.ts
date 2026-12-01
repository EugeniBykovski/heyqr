import "server-only";
import { cookies, headers } from "next/headers";
import { setRequestLocale } from "next-intl/server";
import { cache } from "react";
import { menuLanguageCookie, menuLanguagesOf, pickGuestLanguage, type MenuLanguage } from "@/entities/qr";
import type { Locale } from "@/i18n/locales";
import { resolveShortLink } from "@/server/billing/access";
import { db } from "@/server/db";
import { visitorLocale } from "./locale";

/** The code's public answer, once per request (the layout, metadata and page all ask). */
export const loadHosted = cache(async (code: string) => {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(code)) return null;
  const answer = await resolveShortLink(db, code);
  return answer.kind === "hosted" ? answer : null;
});

export type GuestMenuLanguage = { lang: MenuLanguage; languages: MenuLanguage[]; fallbackFrom: MenuLanguage | null };

/**
 * HEY-216: the language of a public page. A menu published in several languages opens in the guest's remembered choice
 * (if still published), else their browser's best published match, else its default, and the whole page (labels,
 * `lang`, direction) follows. Every other page, and a single-language menu, keeps the guest's browser language for
 * the labels, as before.
 */
export const guestLanguage = cache(async (code: string): Promise<{ locale: Locale; menu: GuestMenuLanguage | null }> => {
  const answer = await loadHosted(code);
  const content = answer?.page.content;
  const languages = content?.type === "menu" ? menuLanguagesOf(content) : [];
  const remembered = (await cookies()).get(menuLanguageCookie(code))?.value ?? null;
  const pick = pickGuestLanguage(languages, remembered, (await headers()).get("accept-language") ?? "");
  if (!pick) return { locale: await visitorLocale(), menu: null };
  return { locale: pick.lang, menu: { ...pick, languages } };
});

/** Every page under /p/<code> renders on its own: each sets the page's language before translating. */
export async function applyGuestLocale(code: string) {
  const view = await guestLanguage(code);
  setRequestLocale(view.locale);
  return view;
}
