import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ArrowLeftIcon } from "lucide-react";
import { env } from "@/env";
import { QrPreview } from "@/entities/qr";
import { PlacementWizard, PlacementZip } from "@/features/qr-placements";
import { Link } from "@/i18n/navigation";
import { resolveLocale } from "@/i18n/server";
import { accountUsage } from "@/server/billing/allowances";
import { db } from "@/server/db";
import { fileStates, placementsOf, scansByPlacement, sourceProblem } from "@/server/placements/placements";
import { utcDay } from "@/server/qr/scans";
import { getQrCode } from "@/server/qr/repository";
import { PLANS } from "@/shared/config/catalog-core";
import { shortLinkUrl } from "@/shared/lib/short-link";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { requireAccount } from "../../../../require-account";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("placements");
  return { title: t("title"), robots: { index: false } };
}

const DAY = 86_400_000;
const isDay = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

/** The report's period, in UTC days (the convention of every scan count in HeyQR): last 7 or 30 days, or a custom range. */
function period(query: Record<string, string | string[] | undefined>, now: Date) {
  const today = utcDay(now);
  const back = (n: number) => utcDay(new Date(now.getTime() - n * DAY));
  const range = query.range === "30d" ? "30d" : query.range === "custom" ? "custom" : "7d";
  if (range === "custom" && isDay(query.from) && isDay(query.to)) {
    let from = query.from <= query.to ? query.from : query.to;
    let to = query.from <= query.to ? query.to : query.from;
    if (to > today) to = today;
    // At most a year at a time.
    if (Date.parse(to) - Date.parse(from) > 365 * DAY) from = utcDay(new Date(Date.parse(to) - 365 * DAY));
    return { range, from, to } as const;
  }
  if (range === "custom") return { range, from: back(29), to: today } as const;
  return { range, from: back(range === "30d" ? 29 : 6), to: today } as const;
}

/*
 * HEY-210 design 1–9 "QR placements": print one Dynamic code's design in several places, each with its own Dynamic code
 * (own short link and scans). Create them against the plan's Dynamic slots, download all of them as one ZIP, and compare
 * scans by placement. The source code, its link and scans stay as they are.
 */
export default async function PlacementsPage({ params, searchParams }: PageProps<"/[locale]/dashboard/qr/[id]/placements">) {
  const locale = await resolveLocale(params);
  const { id } = await params;
  const query = await searchParams;
  const user = await requireAccount(locale, `/dashboard/qr/${encodeURIComponent(id)}/placements`, query);
  const source = await getQrCode(user.id, id);
  if (!source) notFound();
  const [t, format, usage] = await Promise.all([getTranslations("placements"), getFormatter(), accountUsage(db, user.id)]);
  const problem = sourceProblem(source);
  const base = env.NEXT_PUBLIC_SHORT_LINK_BASE;
  const strip = (u: string) => u.replace(/^https?:\/\//, "").replace(/\/$/, "");

  const header = (
    <div className="flex flex-col gap-3">
      <Button asChild variant="ghost" size="sm" className="self-start">
        <Link href={`/dashboard/qr/${source.id}`}>
          <ArrowLeftIcon aria-hidden className="rtl:-scale-x-100" />
          {source.name}
        </Link>
      </Button>
      <h1 className="text-h1">{t("title")}</h1>
      <p className="max-w-measure text-secondary-foreground">
        {problem ? t("leadGeneric") : t("lead", { design: source.layouts[0]?.name ?? source.name, dest: strip(source.destination ?? "") })}
      </p>
    </div>
  );
  if (problem)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <section className="flex max-w-measure flex-col gap-2 rounded-2xl border border-border bg-surface p-5">
          <h2 className="text-h3">{t(`unsupported.${problem}.title`)}</h2>
          <p className="text-secondary-foreground">{t(`unsupported.${problem}.text`)}</p>
        </section>
      </div>
    );

  const now = new Date();
  const p = period(query, now);
  const [list, files, report] = await Promise.all([
    placementsOf(db, user.id, source.id),
    fileStates(db, user.id, source.id),
    scansByPlacement(db, user.id, source.id, p.from, p.to),
  ]);
  const codes = await Promise.all(list.map((pl) => getQrCode(user.id, pl.qrCodeId)));
  const slots = { used: usage.dynamic.used, limit: usage.dynamic.limit, available: Math.max(0, usage.dynamic.limit - usage.dynamic.used) };
  const total = report.reduce((n, r) => n + r.scans, 0);
  const top = Math.max(1, ...report.map((r) => r.scans));
  const day = (d: string) => format.dateTime(new Date(`${d}T00:00:00Z`), { dateStyle: "medium", timeZone: "UTC" });
  const rangeHref = (range: string) => `/dashboard/qr/${source.id}/placements?range=${range}#by-placement`;

  return (
    <div className="flex flex-col gap-6">
      {header}

      {usage.plan ? (
        <PlacementWizard
          // Fresh counts from the server after every create (router.refresh), not the first render's.
          key={`${slots.used}/${slots.limit}/${list.length}`}
          sourceQrCodeId={source.id}
          existing={list.map((x) => x.name)}
          slots={slots}
          plan={usage.plan.id}
          studioLimit={PLANS.studio.dyn}
          quick={t("quick").split("|")}
        />
      ) : (
        <section className="flex max-w-measure flex-col items-start gap-2 rounded-2xl border border-border bg-surface p-5">
          <h2 className="text-h3">{t("noPlan.title")}</h2>
          <p className="text-secondary-foreground">{t("noPlan.text", { starter: PLANS.starter.dyn, studio: PLANS.studio.dyn })}</p>
          <Button asChild variant="primary">
            <Link href="/pricing#compare">{t("noPlan.action")}</Link>
          </Button>
        </section>
      )}

      {list.length ? (
        <>
          <section aria-labelledby="placements-codes" className="flex flex-col gap-3">
            <h2 id="placements-codes" className="text-h3">
              {t("codes.title", { count: list.length })}
            </h2>
            <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {list.map((pl, i) => {
                const code = codes[i];
                const layout = code?.layouts[0]?.design.layout;
                const link = pl.shortCode ? shortLinkUrl(base, pl.shortCode) : "";
                return (
                  <li key={pl.qrCodeId} className="flex items-center gap-3 rounded-xl border border-border bg-surface p-3">
                    <span className="size-16 shrink-0 overflow-hidden rounded-md bg-subtle p-1">
                      {layout && link ? <QrPreview layout={layout} value={link} label={t("codes.preview", { name: pl.name })} /> : null}
                    </span>
                    <span className="flex min-w-0 grow flex-col gap-0.5">
                      <Link href={`/dashboard/qr/${pl.qrCodeId}`} className="font-semibold [overflow-wrap:anywhere] hover:underline">
                        {pl.name}
                      </Link>
                      <bdi dir="ltr" className="truncate font-mono text-caption text-muted-foreground">
                        {strip(link)}
                      </bdi>
                    </span>
                    <span className="flex shrink-0 flex-col items-end text-end">
                      <b className="tabular-nums">{report[i]?.scans ?? 0}</b>
                      <span className="text-caption text-muted-foreground">{t("codes.scans")}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>

          <PlacementZip sourceQrCodeId={source.id} placements={list.map((x) => ({ qrCodeId: x.qrCodeId, name: x.name }))} initial={files} />

          <section
            id="by-placement"
            aria-labelledby="placements-report"
            className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5 shadow-1"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="placements-report" className="text-h3">
                {t("report.title")}
              </h2>
              <nav aria-label={t("report.range")} className="flex rounded-full border border-border bg-subtle p-0.5">
                {(["7d", "30d", "custom"] as const).map((r) => (
                  <Link
                    key={r}
                    href={rangeHref(r)}
                    aria-current={p.range === r ? "page" : undefined}
                    className="min-h-9 rounded-full px-3 py-1.5 text-[0.8125rem] font-semibold text-secondary-foreground aria-[current=page]:bg-surface aria-[current=page]:text-foreground aria-[current=page]:shadow-segment"
                  >
                    {t(`report.${r}`)}
                  </Link>
                ))}
              </nav>
            </div>
            {p.range === "custom" ? (
              <form method="get" action={`#by-placement`} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="range" value="custom" />
                <label className="flex flex-col gap-1 text-label">
                  {t("report.from")}
                  <input
                    type="date"
                    name="from"
                    defaultValue={p.from}
                    max={utcDay(now)}
                    className="min-h-11 rounded-md border border-input bg-surface px-3"
                  />
                </label>
                <label className="flex flex-col gap-1 text-label">
                  {t("report.to")}
                  <input
                    type="date"
                    name="to"
                    defaultValue={p.to}
                    max={utcDay(now)}
                    className="min-h-11 rounded-md border border-input bg-surface px-3"
                  />
                </label>
                <Button type="submit" size="sm">
                  {t("report.apply")}
                </Button>
              </form>
            ) : null}
            <p className="text-caption text-muted-foreground">{t("report.period", { from: day(p.from), to: day(p.to) })}</p>
            {total === 0 ? (
              <div className="flex flex-col gap-1 rounded-lg border border-dashed border-border p-4">
                <b className="text-[0.875rem]">{t("report.emptyTitle")}</b>
                <span className="text-caption text-secondary-foreground">{t("report.emptyText")}</span>
              </div>
            ) : null}
            <ul className="flex flex-col gap-2.5">
              {report.map((r) => (
                <li key={r.qrCodeId} className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)_auto] items-center gap-3 text-[0.875rem]">
                  <span className="flex min-w-0 flex-col">
                    <b className="[overflow-wrap:anywhere]">{r.name}</b>
                    <span className="text-caption text-muted-foreground">
                      {t("report.share", { pct: total ? Math.round((r.scans / total) * 100) : 0 })}
                    </span>
                  </span>
                  <span aria-hidden className="h-2 overflow-hidden rounded-full bg-subtle">
                    <span className={cn("block h-full rounded-full bg-primary")} style={{ width: `${(r.scans / top) * 100}%` }} />
                  </span>
                  <b className="text-end tabular-nums">{format.number(r.scans)}</b>
                </li>
              ))}
            </ul>
            <p className="text-caption text-muted-foreground">{t("report.note")}</p>
          </section>
        </>
      ) : null}
    </div>
  );
}
