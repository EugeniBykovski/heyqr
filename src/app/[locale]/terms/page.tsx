import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { resolveLocale } from "@/i18n/server";
import { supportEmail } from "@/server/support";
import { legalDocument } from "@/shared/content/legal";
import { LegalPage } from "@/widgets/legal";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("legal");
  // HEY-193: a draft pending legal review stays out of search until it is approved.
  return { title: t("terms.title"), robots: { index: false, follow: true } };
}

/** HEY-193: Terms of Service (Regulamin), in Polish on /pl and in English elsewhere (draft for owner/legal review; docs/legal/REVIEW.md). */
export default async function Page({ params }: PageProps<"/[locale]/terms">) {
  const locale = await resolveLocale(params);
  return <LegalPage doc={legalDocument("terms", locale)} locale={locale} support={supportEmail()} />;
}
