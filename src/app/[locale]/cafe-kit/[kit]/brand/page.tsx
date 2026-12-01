import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { isHostedContent } from "@/entities/qr";
import { BrandStep, kitStepHref } from "@/features/cafe-kit";
import { kitWords } from "@/server/cafe-kit/service";
import { env } from "@/env";
import { shortLinkUrl } from "@/shared/lib/short-link";
import { KitHeader } from "@/widgets/cafe-kit";
import { kitPage, one } from "../../kit-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("cafeKit");
  return { title: `${t("steps.brand")} · ${t("meta.title")}`, robots: { index: false } };
}

/**
 * Design HEY-211 · 5–6 "Logo and colors", and HEY-211 · 9 "New menu · back in Café Kit": right after the menu was
 * published (or saved without a plan) the banner says what happened, once (?menu=).
 */
export default async function KitBrandPage({ params, searchParams }: PageProps<"/[locale]/cafe-kit/[kit]/brand">) {
  const query = await searchParams;
  const { locale, kit, qr, brand, value } = await kitPage(params, "brand", query);
  const [t, tm, words] = await Promise.all([getTranslations("cafeKit.brand"), getTranslations("cafeKit.menu"), kitWords(locale)]);
  const venue = isHostedContent(qr.content) && qr.content.type === "menu" ? qr.content.name : qr.name;
  const menu = one(query.menu);
  const link = qr.shortCode ? shortLinkUrl(env.NEXT_PUBLIC_SHORT_LINK_BASE, qr.shortCode).replace(/^https?:\/\//, "") : "";
  return (
    <div className="mx-auto flex w-full max-w-wide flex-col gap-8 px-4 py-8 sm:px-6">
      <KitHeader
        path={kit.path}
        step="brand"
        reached={kit.step as "brand"}
        kitId={kit.id}
        backHref={kitStepHref(kit.id, kit.path === "menu" ? "menu" : "link", kit.path)}
        kicker={t("kicker")}
        title={t("title", { venue: venue || qr.name })}
        lead={t("lead")}
      >
        {menu === "published" && link ? (
          <p role="status" className="max-w-measure rounded-lg bg-success-soft p-3.5 text-[0.875rem] text-success">
            {tm("published", { link })}
          </p>
        ) : menu === "saved" ? (
          <p role="status" className="max-w-measure rounded-lg bg-info-soft p-3.5 text-[0.875rem]">
            {tm("saved")}
          </p>
        ) : null}
      </KitHeader>
      <BrandStep
        kitId={kit.id}
        initial={brand}
        venue={venue}
        captions={words.captions}
        fallback={words.fallback}
        model={qr.model}
        value={value}
        names={words.names}
      />
    </div>
  );
}
