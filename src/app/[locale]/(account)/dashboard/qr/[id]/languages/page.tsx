import { ArrowLeftIcon, ExternalLinkIcon } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { env } from "@/env";
import { menuLanguagesOf, readHostedContent } from "@/entities/qr";
import { LanguagesEditor } from "@/features/menu-languages";
import { PublishButton } from "@/features/qr-editor";
import { Link } from "@/i18n/navigation";
import { LOCALES, textDirection } from "@/i18n/locales";
import { resolveLocale } from "@/i18n/server";
import { db } from "@/server/db";
import { hostedStatus, latestHostedVersion } from "@/server/qr/hosted";
import { getQrCode } from "@/server/qr/repository";
import { shortLinkUrl } from "@/shared/lib/short-link";
import { Button } from "@/shared/ui/button";
import { requireAccount } from "../../../../require-account";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("qr.menuLanguages");
  return { title: t("title"), robots: { index: false } };
}

/** HEY-216: the owner's menu languages, translations and allergen information (owner only; others get a 404). */
export default async function MenuLanguagesPage({ params, searchParams }: PageProps<"/[locale]/dashboard/qr/[id]/languages">) {
  const locale = await resolveLocale(params);
  const { id } = await params;
  const user = await requireAccount(locale, `/dashboard/qr/${encodeURIComponent(id)}/languages`, await searchParams);
  const qr = await getQrCode(user.id, id);
  const draft = qr ? readHostedContent(qr.content) : null;
  if (!qr || qr.model !== "dynamic" || draft?.type !== "menu") notFound();
  const t = await getTranslations("qr.menuLanguages");
  const published = await latestHostedVersion(db, qr.id);
  const status = await hostedStatus(db, qr);
  const publishedLive = published?.content.type === "menu" ? menuLanguagesOf(published.content) : [];
  const languages = LOCALES.map((l) => ({ code: l.code, native: l.native, english: l.english, flag: l.flag, dir: textDirection(l.code) }));
  const publicHref = qr.shortCode ? shortLinkUrl(env.NEXT_PUBLIC_SHORT_LINK_BASE, qr.shortCode) : null;
  return (
    <div className="mx-auto flex w-full max-w-190 flex-col gap-6">
      <Button asChild variant="ghost" size="sm" className="self-start">
        <Link href={`/dashboard/qr/${qr.id}`}>
          <ArrowLeftIcon aria-hidden className="rtl:-scale-x-100" />
          {t("back")}
        </Link>
      </Button>
      <header className="flex flex-col gap-1.5">
        <h1 className="text-h1">{t("title")}</h1>
        <p className="text-secondary-foreground">{t("lead", { name: qr.name })}</p>
      </header>
      <div className="flex flex-wrap items-center gap-3 rounded-xl bg-subtle p-3">
        <p className="min-w-0 flex-1 text-caption text-secondary-foreground">
          {status.changed || !status.published ? t("unpublished") : t("upToDate")}
        </p>
        {status.changed || !status.published ? <PublishButton qrCodeId={qr.id} size="md" /> : null}
        {publicHref && status.published ? (
          <Button asChild variant="ghost" size="sm">
            <a href={publicHref} target="_blank" rel="noreferrer">
              <ExternalLinkIcon aria-hidden />
              {t("openLive")}
            </a>
          </Button>
        ) : null}
      </div>
      <LanguagesEditor qrCodeId={qr.id} initial={draft} languages={languages} publishedLive={publishedLive} />
    </div>
  );
}
