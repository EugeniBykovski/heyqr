import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { env } from "@/env";
import { menuName, nextChange, readHostedContent, resolveAt } from "@/entities/qr";
import { db } from "@/server/db";
import { latestHostedVersion } from "@/server/qr/hosted";
import { HostedPageEditor } from "@/features/qr-editor";
import { stableJson } from "@/shared/lib/stable-json";
import { resolveLocale } from "@/i18n/server";
import { getQrCode } from "@/server/qr/repository";
import { previewShortLink, shortLinkUrl } from "@/shared/lib/short-link";
import { requireAccount } from "../../../../require-account";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("qr.hostedEditor");
  return { title: t("title"), robots: { index: false } };
}

/** QR details → Edit page (hosted codes only): the owner's draft in the page editor. */
export default async function HostedContentPage({ params, searchParams }: PageProps<"/[locale]/dashboard/qr/[id]/content">) {
  const locale = await resolveLocale(params);
  const { id } = await params;
  const user = await requireAccount(locale, `/dashboard/qr/${encodeURIComponent(id)}/content`, await searchParams);
  const qr = await getQrCode(user.id, id);
  const content = qr ? readHostedContent(qr.content) : null;
  if (!qr || !content) notFound();
  const short = (
    qr.shortCode ? shortLinkUrl(env.NEXT_PUBLIC_SHORT_LINK_BASE, qr.shortCode) : previewShortLink(env.NEXT_PUBLIC_SHORT_LINK_BASE)
  ).replace(/^https?:\/\//, "");
  // HEY-214: what the published schedule shows guests now and when it next changes (venue time zone, server clock).
  const published = content.type === "menu" ? await latestHostedVersion(db, qr.id) : null;
  const ps = published?.content.type === "menu" ? published.content.schedule : undefined;
  const now = new Date();
  const next = ps ? nextChange(ps, now) : null;
  const scheduleLive =
    content.type !== "menu"
      ? undefined
      : ps
        ? {
            name: menuName(ps, resolveAt(ps, now).menu),
            next: next ? { name: menuName(ps, next.menu), at: next.at.toISOString() } : null,
            timeZone: ps.timeZone,
            published: stableJson(ps),
          }
        : null;
  return <HostedPageEditor qrCodeId={qr.id} initial={content} shortLabel={short} scheduleLive={scheduleLive} />;
}
