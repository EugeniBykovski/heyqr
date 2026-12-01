import { ArrowRightIcon, PrinterIcon, SmartphoneIcon } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { Button } from "@/shared/ui/button";
import { KitHeader, KitPieceCard, mmSize } from "@/widgets/cafe-kit";
import { kitPage } from "../../kit-page";
import { destinationLabel } from "../../destination-label";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("cafeKit");
  return { title: `${t("steps.preview")} · ${t("meta.title")}`, robots: { index: false } };
}

/**
 * Design HEY-211 · 10 "Preview all three pieces": each piece at its exact size, with Print Preview and its own phone
 * test (HEY-208, bound to that layout, its finished size and the destination). Before any purchase.
 */
export default async function KitPreviewPage({ params, searchParams }: PageProps<"/[locale]/cafe-kit/[kit]/preview">) {
  const query = await searchParams;
  const { kit, qr, pieces, value, hosted, destination } = await kitPage(params, "preview", query);
  const t = await getTranslations("cafeKit.preview");
  const dest = await destinationLabel(qr, hosted, destination);
  const print = (layoutId: string) => `/print?qr=${qr.id}&layout=${layoutId}&from=cafe-kit&kit=${kit.id}`;
  return (
    <div className="mx-auto flex w-full max-w-wide flex-col gap-8 px-4 py-8 sm:px-6">
      <KitHeader
        path={kit.path}
        step="preview"
        reached={kit.step as "preview"}
        kitId={kit.id}
        backHref={`/cafe-kit/${kit.id}/brand`}
        kicker={t("kicker")}
        title={t("title")}
        lead={t("lead", { dest })}
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-3">
        {await Promise.all(
          pieces.map(async (p) => (
            <KitPieceCard
              key={p.piece}
              name={p.name}
              dims={await mmSize(p.finished.width, p.finished.height)}
              layout={p.layout}
              value={value}
              test={p.test}
            >
              <Button asChild size="sm">
                <Link href={print(p.layoutId)}>
                  <PrinterIcon aria-hidden />
                  {t("printPreview")}
                </Link>
              </Button>
              {p.test.state !== "unavailable" ? (
                <Button asChild size="sm" variant="ghost">
                  <Link href={`${print(p.layoutId)}#phone-test`}>
                    <SmartphoneIcon aria-hidden />
                    {t("test")}
                  </Link>
                </Button>
              ) : null}
            </KitPieceCard>
          )),
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild variant="primary">
          <Link href={`/cafe-kit/${kit.id}/review`}>
            {t("continue")}
            <ArrowRightIcon aria-hidden className="rtl:-scale-x-100" />
          </Link>
        </Button>
        <Button asChild variant="ghost">
          <Link href={`/cafe-kit/${kit.id}/brand`}>{t("editBrand")}</Link>
        </Button>
      </div>
    </div>
  );
}
