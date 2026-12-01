import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { applyVisitorLocale } from "@/app/p/locale";
import { PhoneTestPage } from "@/features/print-preview";
import { phoneView } from "@/server/phone-test/service";

export async function generateMetadata(): Promise<Metadata> {
  await applyVisitorLocale();
  const t = await getTranslations("phoneTest.phone");
  return { title: t("pageTitle") };
}

/**
 * HEY-208 design "Phone side · test scan": what the test code checks and where the printed code leads. Rendering this
 * page changes nothing (a link preview or a scanner's prefetch reads it too); its script reports that it opened, and
 * only the person's buttons answer the test. The destination is the one bound to the test on the server.
 */
export default async function PhoneTestRoute({ params }: PageProps<"/r/t/[token]">) {
  await applyVisitorLocale();
  const { token } = await params;
  const view = await phoneView(token);
  return (
    <main>
      <PhoneTestPage token={token} view={view} />
    </main>
  );
}
