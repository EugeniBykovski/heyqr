import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { resolveLocale } from "@/i18n/server";
import { getSession } from "@/server/auth";
import { hasKit, openKit } from "@/server/cafe-kit/kit";
import { db } from "@/server/db";
import { getQrCode } from "@/server/qr/repository";
import { kitStepHref } from "@/features/cafe-kit";
import { CafeKitLanding } from "@/widgets/cafe-kit";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("cafeKit.meta");
  return { title: t("title"), description: t("description") };
}

/** Design HEY-211 · 1–2: the Café Kit landing (public). A signed-in owner with an unfinished kit can continue it. */
export default async function CafeKitPage({ params }: PageProps<"/[locale]/cafe-kit">) {
  const locale = await resolveLocale(params);
  const session = await getSession();
  const kit = session ? await openKit(db, session.user.id) : null;
  let resume: { href: string; name: string; step: string } | null = null;
  if (kit && session) {
    const t = await getTranslations("cafeKit");
    const qr = kit.qrCodeId ? await getQrCode(session.user.id, kit.qrCodeId) : undefined;
    const step = kit.step === "done" ? "review" : (kit.step as Parameters<typeof kitStepHref>[1]);
    resume = { href: kitStepHref(kit.id, step, kit.path), name: qr?.name ?? t("kicker"), step: t(`steps.${step}`) };
  }
  // HEY-217: a signed-in owner without any kit sees Henny's empty state where a kit would continue.
  const empty = session && !kit ? !(await hasKit(db, session.user.id)) : false;
  return (
    <div className="mx-auto w-full max-w-wide px-4 py-10 sm:px-6 lg:py-14">
      <CafeKitLanding locale={locale} resume={resume} empty={empty} />
    </div>
  );
}
