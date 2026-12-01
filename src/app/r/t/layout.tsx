import type { Metadata, Viewport } from "next";
import { DM_Sans } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import type { ReactNode } from "react";
import { applyVisitorLocale } from "@/app/p/locale";
import { textDirection } from "@/i18n/locales";
import "../../globals.css";

const dmSans = DM_Sans({ subsets: ["latin", "latin-ext"], axes: ["opsz"], variable: "--font-dm-sans", display: "swap" });

export const viewport: Viewport = { themeColor: "#F7F7F8", width: "device-width", initialScale: 1 };

export function generateMetadata(): Metadata {
  return { robots: { index: false, follow: false }, referrer: "no-referrer" };
}

/**
 * HEY-208: the phone side of "Test on your phone", opened from a test code. Like the public hosted pages (/p), it has
 * no locale in its URL (the code can't carry one): the phone's browser language picks it, otherwise English.
 */
export default async function PhoneTestRootLayout({ children }: { children: ReactNode }) {
  const locale = await applyVisitorLocale();
  const all = await getMessages({ locale });
  return (
    <html lang={locale} dir={textDirection(locale)} className={dmSans.variable}>
      <body className="min-h-dvh bg-page text-foreground">
        <NextIntlClientProvider locale={locale} messages={{ phoneTest: all.phoneTest }}>
          {children}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
