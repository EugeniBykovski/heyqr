import "server-only";
import { notFound } from "next/navigation";
import type { KitStep } from "@/entities/cafe-kit";
import { resolveLocale } from "@/i18n/server";
import { loadKit } from "@/server/cafe-kit/service";
import { encodedValue } from "@/server/qr/export";
import { requireAccount } from "../(account)/require-account";

type Query = Record<string, string | string[] | undefined>;

/**
 * A kit step page's start: the signed-in owner (else sign in and come back to this exact step), the owner's kit and its
 * code, or 404 (another account's kit is never found).
 */
export async function kitPage(params: Promise<{ locale: string; kit: string }>, step: KitStep | "seasonal", query: Query) {
  const locale = await resolveLocale(params);
  const { kit: kitId } = await params;
  const user = await requireAccount(locale, `/cafe-kit/${encodeURIComponent(kitId)}/${step}`, query);
  const loaded = await loadKit(user.id, kitId);
  const qr = loaded?.qr;
  if (!loaded || !qr) notFound();
  return { locale, user, ...loaded, qr, value: encodedValue(qr) };
}

export const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
