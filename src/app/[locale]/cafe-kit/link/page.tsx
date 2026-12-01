import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LinkStep } from "@/features/cafe-kit";
import { resolveLocale } from "@/i18n/server";
import { kitOf } from "@/server/cafe-kit/kit";
import { db } from "@/server/db";
import { getQrCode } from "@/server/qr/repository";
import { KitHeader } from "@/widgets/cafe-kit";
import { requireAccount } from "../../(account)/require-account";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("cafeKit");
  return { title: `${t("steps.link")} · ${t("meta.title")}`, robots: { index: false } };
}

/** Design HEY-211 · 3–4 "Existing link · Step 1". With ?kit= it is that kit's first step again. */
export default async function KitLinkPage({ params, searchParams }: PageProps<"/[locale]/cafe-kit/link">) {
  const locale = await resolveLocale(params);
  const query = await searchParams;
  const user = await requireAccount(locale, "/cafe-kit/link", query);
  const t = await getTranslations("cafeKit.link");
  const kit = typeof query.kit === "string" ? await kitOf(db, user.id, query.kit) : null;
  const qr = kit?.path === "link" && kit.qrCodeId ? await getQrCode(user.id, kit.qrCodeId) : undefined;
  const url = qr?.content.type === "website" ? qr.content.url : "";
  return (
    <div className="mx-auto flex w-full max-w-wide flex-col gap-8 px-4 py-8 sm:px-6">
      <KitHeader
        path="link"
        step="link"
        reached={kit && qr ? (kit.step as "brand") : "link"}
        kitId={qr && kit ? kit.id : null}
        backHref="/cafe-kit"
        kicker={t("kicker")}
        title={t("title")}
        lead={t("lead")}
      />
      <LinkStep
        kitId={qr && kit ? kit.id : undefined}
        initialUrl={url}
        initialVenue={qr?.name ?? ""}
        lockedUrl={Boolean(qr?.shortCode || qr?.purchasedAt)}
      />
    </div>
  );
}
