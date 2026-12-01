import "server-only";
import { and, eq, isNull, ne, or } from "drizzle-orm";
import type { Locale } from "@/i18n/locales";
import { db } from "../db";
import * as schema from "../db/schema";

/**
 * HEY-209: the language an owner last used on their codes, so alert emails reach them in it (English until known).
 * Written only when it changed.
 */
export async function rememberLocale(userId: string, locale: Locale): Promise<void> {
  await db
    .update(schema.user)
    .set({ locale })
    .where(and(eq(schema.user.id, userId), or(isNull(schema.user.locale), ne(schema.user.locale, locale))));
}
