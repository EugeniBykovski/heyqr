import {
  CalendarClockIcon,
  DownloadIcon,
  LeafIcon,
  LoaderCircleIcon,
  MapPinIcon,
  SmartphoneIcon,
  UtensilsCrossedIcon,
  LanguagesIcon,
} from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { DEFAULT_PRINT_SETTINGS, printSettingsQuery } from "@/entities/qr";
import { RefreshWhilePending } from "@/features/cafe-kit";
import { Link, redirect } from "@/i18n/navigation";
import { accountUsage } from "@/server/billing/allowances";
import { canDownloadPrintPack } from "@/server/billing/entitlements";
import { reachStep } from "@/server/cafe-kit/kit";
import { db } from "@/server/db";
import { FAILURE_THRESHOLD, CHECK_EVERY, monitorViews } from "@/server/monitor/monitor";
import { loadPrint } from "@/server/print/load";
import { Button } from "@/shared/ui/button";
import { coverageOf, MonitorCard, monitorDisplay } from "@/widgets/link-monitor";
import { KitHeader } from "@/widgets/cafe-kit";
import { destinationLabel } from "../../destination-label";
import { kitPage, one } from "../../kit-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("cafeKit.done");
  return { title: t("title"), robots: { index: false } };
}

/**
 * Design HEY-211 · 14 "After publishing": the kit's files (one ZIP, or each piece's files through the existing Print
 * Pack and export routes), the link's monitoring as HEY-209 reports it for this code (or why it doesn't apply), and
 * what's next. Downloading again is free: nothing here starts a checkout or uses an allowance.
 */
export default async function KitDonePage({ params, searchParams }: PageProps<"/[locale]/cafe-kit/[kit]/done">) {
  const query = await searchParams;
  const { locale, kit, user, qr, pieces, hosted, destination } = await kitPage(params, "done", query);
  const [t, tk] = await Promise.all([getTranslations("cafeKit.done"), getTranslations("cafeKit")]);
  const unlocked = await canDownloadPrintPack(user.id, qr);
  const paid = one(query.checkout) === "success";
  if (!unlocked && !paid) return redirect({ href: `/cafe-kit/${kit.id}/review`, locale });
  if (unlocked) await reachStep(db, user.id, kit.id, "done");
  const dest = await destinationLabel(qr, hosted, destination);

  if (!unlocked)
    return (
      <div className="mx-auto flex w-full max-w-measure flex-col items-start gap-4 px-4 py-14 sm:px-6">
        <RefreshWhilePending />
        <h1 className="flex items-center gap-2 text-h1">
          <LoaderCircleIcon aria-hidden className="size-6 animate-spin motion-reduce:animate-none" />
          {t("confirming")}
        </h1>
        <p role="status" className="text-secondary-foreground">
          {t("confirmingText")}
        </p>
      </div>
    );

  const usage = await accountUsage(db, user.id);
  const coverage = coverageOf(qr, Boolean(hosted), Boolean(usage.plan));
  const monitor = monitorDisplay(
    coverage,
    qr.model === "dynamic" ? ((await monitorViews(db, [qr.id], { checks: 5 })).get(qr.id) ?? null) : null,
  );
  const settings = printSettingsQuery(DEFAULT_PRINT_SETTINGS);
  const files = await Promise.all(
    pieces.map(async (p) => {
      const loaded = await loadPrint(user.id, p.layoutId, {});
      const key = loaded.ok ? loaded.ctx.page.renderKey : "";
      const href = (file: string) =>
        `/api/print/files/${p.layoutId}?file=${file}&key=${key}&nav=1&qr=${qr.id}&locale=${locale}&${settings}`;
      return {
        ...p,
        links: [
          { label: t("pdf"), href: href("pdf") },
          { label: t("svg"), href: href("svg") },
          { label: t("png"), href: `/api/export/${p.layoutId}?format=png&dpi=300` },
          { label: t("spec"), href: href("spec") },
        ],
      };
    }),
  );

  return (
    <div className="mx-auto flex w-full max-w-wide flex-col gap-8 px-4 py-8 sm:px-6">
      <KitHeader
        path={kit.path}
        step="review"
        reached="done"
        kitId={kit.id}
        backHref="/cafe-kit"
        kicker={tk("kicker")}
        title={t("title")}
        lead={t("lead", { dest })}
      />
      <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <div className="flex min-w-0 flex-col gap-6">
          <section
            aria-labelledby="kit-zip"
            className="flex flex-col items-start gap-3 rounded-2xl border border-border bg-surface p-5 shadow-1"
          >
            <h2 id="kit-zip" className="text-h3">
              {t("zip")}
            </h2>
            <p className="text-caption text-secondary-foreground">{t("zipText")}</p>
            <Button asChild variant="primary">
              <a href={`/api/cafe-kit/${kit.id}/zip?locale=${locale}`} download>
                <DownloadIcon aria-hidden />
                {t("zip")}
              </a>
            </Button>
            <p className="text-caption text-muted-foreground">{t("again")}</p>
          </section>
          <section aria-labelledby="kit-files" className="flex flex-col gap-3">
            <h2 id="kit-files" className="text-label">
              {t("files")}
            </h2>
            <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-3">
              {files.map((p) => (
                <li key={p.piece} className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-surface p-4">
                  <b className="[overflow-wrap:anywhere]">{p.name}</b>
                  <ul className="flex flex-col gap-1">
                    {p.links.map((l) => (
                      <li key={l.label}>
                        <a
                          href={l.href}
                          className="inline-flex min-h-9 items-center gap-1.5 text-[0.875rem] font-semibold text-accent-text underline"
                        >
                          <DownloadIcon aria-hidden className="size-3.5" />
                          {l.label}
                        </a>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          {monitor && qr.destination ? (
            <MonitorCard
              display={monitor}
              destination={qr.destination}
              email={user.email}
              editHref={`/dashboard/qr/${qr.id}?edit=destination#destination`}
              threshold={FAILURE_THRESHOLD}
              everyMinutes={CHECK_EVERY}
            />
          ) : (
            <section aria-labelledby="kit-mon" className="flex flex-col gap-1.5 rounded-2xl border border-border bg-surface p-5">
              <h2 id="kit-mon" className="text-h3">
                {t("monitor")}
              </h2>
              <b className="text-[0.875rem]">
                {hosted ? t("monitorHosted") : qr.model === "static" ? t("monitorStatic") : t("monitorTrial")}
              </b>
              <p className="text-caption text-secondary-foreground">
                {hosted ? t("monitorHostedText") : qr.model === "static" ? t("monitorStaticText") : t("monitorTrialText")}
              </p>
            </section>
          )}
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link href={`/dashboard/qr/${qr.id}`}>{t("details")}</Link>
            </Button>
            <Button asChild size="sm" variant="ghost">
              <Link href="/dashboard">{t("library")}</Link>
            </Button>
            {pieces[0] ? (
              <Button asChild size="sm" variant="ghost">
                <Link href={`/print?qr=${qr.id}&layout=${pieces[0].layoutId}&from=cafe-kit&kit=${kit.id}#phone-test`}>
                  <SmartphoneIcon aria-hidden />
                  {t("test")}
                </Link>
              </Button>
            ) : null}
            {/* HEY-218: seasonal artwork for all three pieces on the same QR links and placements. */}
            <Button asChild size="sm" variant="ghost">
              <Link href={`/cafe-kit/${kit.id}/seasonal`}>
                <LeafIcon aria-hidden />
                {t("seasonal")}
              </Link>
            </Button>
            {/* HEY-214 (design MO214-01): the menu and its schedule, edited and published on the same printed QR. */}
            {hosted ? (
              <Button asChild size="sm" variant="ghost">
                <Link href={`/dashboard/qr/${qr.id}/content`}>
                  <CalendarClockIcon aria-hidden />
                  {t("schedule")}
                </Link>
              </Button>
            ) : null}
            {/* HEY-216: languages and allergen information for a menu built in HeyQR. */}
            {hosted ? (
              <Button asChild size="sm" variant="ghost">
                <Link href={`/dashboard/qr/${qr.id}/languages`}>
                  <LanguagesIcon aria-hidden />
                  {t("languages")}
                </Link>
              </Button>
            ) : null}
            {/* HEY-215: a menu built in HeyQR gets one-tap Sold out from here too. */}
            {hosted ? (
              <Button asChild size="sm" variant="ghost">
                <Link href={`/dashboard/qr/${qr.id}/availability`}>
                  <UtensilsCrossedIcon aria-hidden />
                  {t("availability")}
                </Link>
              </Button>
            ) : null}
            {qr.model === "dynamic" && !hosted && qr.shortCode ? (
              <Button asChild size="sm" variant="ghost">
                <Link href={`/dashboard/qr/${qr.id}/placements`}>
                  <MapPinIcon aria-hidden />
                  {t("placements")}
                </Link>
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
