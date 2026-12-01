import { ArrowLeftIcon, ExternalLinkIcon } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { env } from "@/env";
import { AvailabilityList } from "@/features/menu-availability";
import { Link } from "@/i18n/navigation";
import { resolveLocale } from "@/i18n/server";
import { db } from "@/server/db";
import { availabilityOf } from "@/server/qr/menu-availability";
import { shortLinkUrl } from "@/shared/lib/short-link";
import { Button } from "@/shared/ui/button";
import { requireAccount } from "../../../../require-account";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("qr.availability");
  return { title: t("title"), robots: { index: false } };
}

/** HEY-215: the owner's one-tap Sold out / Return to menu for a published Hosted Menu (owner only; others get a 404). */
export default async function AvailabilityPage({ params, searchParams }: PageProps<"/[locale]/dashboard/qr/[id]/availability">) {
  const locale = await resolveLocale(params);
  const { id } = await params;
  const user = await requireAccount(locale, `/dashboard/qr/${encodeURIComponent(id)}/availability`, await searchParams);
  const found = await availabilityOf(db, user.id, id);
  if (!found) notFound();
  const t = await getTranslations("qr.availability");
  const publicHref = found.qr.shortCode ? shortLinkUrl(env.NEXT_PUBLIC_SHORT_LINK_BASE, found.qr.shortCode) : null;
  return (
    <div className="mx-auto flex w-full max-w-190 flex-col gap-5">
      <Button asChild variant="ghost" size="sm" className="self-start">
        <Link href={`/dashboard/qr/${found.qr.id}`}>
          <ArrowLeftIcon aria-hidden className="rtl:-scale-x-100" />
          {t("back")}
        </Link>
      </Button>
      <header className="flex flex-col gap-1.5">
        <h1 className="text-h1">{t("title")}</h1>
        <p className="text-secondary-foreground">{t("lead", { name: found.qr.name })}</p>
      </header>
      {found.published ? (
        <>
          <AvailabilityList qrCodeId={found.qr.id} dishes={found.dishes} currency={found.published.currency} />
          {publicHref ? (
            <Button asChild variant="ghost" size="sm" className="self-start">
              <a href={publicHref} target="_blank" rel="noreferrer">
                <ExternalLinkIcon aria-hidden />
                {t("openLive")}
              </a>
            </Button>
          ) : null}
          <p className="text-caption text-muted-foreground">{t("note")}</p>
        </>
      ) : (
        <p className="rounded-xl bg-subtle p-4 text-secondary-foreground">{t("notPublished")}</p>
      )}
    </div>
  );
}
