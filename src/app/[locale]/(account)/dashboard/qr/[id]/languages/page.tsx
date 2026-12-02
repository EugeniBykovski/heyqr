import { ArrowLeftIcon, ExternalLinkIcon } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { env } from "@/env";
import { HostedPage } from "@/entities/hosted-page";
import { MENU_LANGUAGES, menuLanguagesOf, pickGuestLanguage, readHostedContent } from "@/entities/qr";
import { LanguagesEditor } from "@/features/menu-languages";
import { PublishButton } from "@/features/qr-editor";
import { Link } from "@/i18n/navigation";
import { localeMeta, LOCALES, textDirection } from "@/i18n/locales";
import { resolveLocale } from "@/i18n/server";
import { db } from "@/server/db";
import { hostedStatus, latestHostedVersion, publicHostedContent } from "@/server/qr/hosted";
import { soldOutIds } from "@/server/qr/menu-availability";
import { getQrCode } from "@/server/qr/repository";
import { shortLinkUrl } from "@/shared/lib/short-link";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { PhoneFrame } from "@/shared/ui/phone-frame";
import { requireAccount } from "../../../../require-account";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("qr.menuLanguages");
  return { title: t("title"), robots: { index: false } };
}

/** HEY-216: the owner's menu languages, translations and allergen information (owner only; others get a 404). */
export default async function MenuLanguagesPage({ params, searchParams }: PageProps<"/[locale]/dashboard/qr/[id]/languages">) {
  const locale = await resolveLocale(params);
  const { id } = await params;
  const query = await searchParams;
  const user = await requireAccount(locale, `/dashboard/qr/${encodeURIComponent(id)}/languages`, query);
  const qr = await getQrCode(user.id, id);
  const draft = qr ? readHostedContent(qr.content) : null;
  if (!qr || qr.model !== "dynamic" || draft?.type !== "menu") notFound();
  const t = await getTranslations("qr.menuLanguages");
  const published = await latestHostedVersion(db, qr.id);
  const status = await hostedStatus(db, qr);
  const publishedLive = published?.content.type === "menu" ? menuLanguagesOf(published.content) : [];
  const languages = LOCALES.map((l) => ({ code: l.code, native: l.native, english: l.english, flag: l.flag, dir: textDirection(l.code) }));
  const publicHref = qr.shortCode ? shortLinkUrl(env.NEXT_PUBLIC_SHORT_LINK_BASE, qr.shortCode) : null;
  /*
   * Design MO216-01: the published menu as a phone in a given language gets it (?preview=<lang>): the same language
   * pick, fallback, availability and allergen filters as the public page. The choices are the published languages and
   * one HeyQR language that isn't published, to show the fallback.
   */
  // A menu without published languages is shown as written, with no language choice.
  const notPublished = publishedLive.length ? MENU_LANGUAGES.find((l) => !publishedLive.includes(l)) : undefined;
  const phoneLangs = publishedLive.length ? [...publishedLive, ...(notPublished ? [notPublished] : [])] : [];
  const wanted = typeof query.preview === "string" && (phoneLangs as string[]).includes(query.preview) ? query.preview : publishedLive[0];
  const pick = wanted ? pickGuestLanguage(publishedLive, null, wanted) : null;
  const lang = pick?.lang ?? null;
  const guestContent =
    published?.content.type === "menu" && qr.shortCode
      ? publicHostedContent(published.content, qr.shortCode, new Date(), await soldOutIds(db, qr.id), lang)
      : null;
  const preview = guestContent ? (
    <aside aria-labelledby="guest-preview" className="flex flex-col gap-3 min-[1100px]:sticky min-[1100px]:top-6 min-[1100px]:self-start">
      <h2 id="guest-preview" className="text-label">
        {t("previewTitle")}
      </h2>
      {phoneLangs.length ? (
        <nav aria-label={t("previewPhone")} className="flex flex-wrap items-center gap-1.5">
          <span className="text-caption text-muted-foreground">{t("previewPhone")}</span>
          {phoneLangs.map((l) => (
            <Link
              key={l}
              href={`/dashboard/qr/${qr.id}/languages?preview=${l}`}
              scroll={false}
              aria-current={l === wanted ? "true" : undefined}
              className={cn(
                "inline-flex min-h-9 items-center rounded-full border border-border px-3 text-caption font-semibold",
                l === wanted ? "bg-accent-soft border-primary" : "bg-surface hover:bg-subtle",
              )}
            >
              <span lang={l}>{localeMeta(l).native}</span>
            </Link>
          ))}
        </nav>
      ) : null}
      <PhoneFrame className="mx-auto w-full max-w-[20rem]">
        <div
          lang={lang ?? undefined}
          dir={lang ? textDirection(lang) : undefined}
          className="min-h-0 flex-1 [scrollbar-width:none] overflow-y-auto"
        >
          <HostedPage
            content={guestContent}
            mode="public"
            menuGuest={{
              // Its own filter memory, so trying filters here never changes the owner's own guest view.
              code: `preview-${qr.shortCode}`,
              languages: [],
              lang,
              fallback: pick?.fallbackFrom ? { wanted: localeMeta(pick.fallbackFrom).native, shown: localeMeta(pick.lang).native } : null,
            }}
          />
        </div>
      </PhoneFrame>
      <p className="text-caption text-muted-foreground">{t("previewNote")}</p>
    </aside>
  ) : null;
  return (
    <div
      className={cn(
        "mx-auto grid w-full gap-6",
        preview ? "max-w-300 min-[1100px]:grid-cols-[minmax(0,47.5rem)_minmax(0,22rem)]" : "max-w-190",
      )}
    >
      <div className="flex min-w-0 flex-col gap-6">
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
      {preview}
    </div>
  );
}
