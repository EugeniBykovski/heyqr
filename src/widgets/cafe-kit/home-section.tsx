import {
  ArrowRightIcon,
  BellRingIcon,
  CalendarClockIcon,
  CircleCheckIcon,
  CircleSlashIcon,
  LeafIcon,
  LinkIcon,
  MapPinIcon,
  SmartphoneIcon,
  UtensilsIcon,
  type LucideIcon,
} from "lucide-react";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { HostedPage } from "@/entities/hosted-page";
import { sampleHostedContent } from "@/entities/qr/model/hosted";
import { Link } from "@/i18n/navigation";
import { getCurrency } from "@/server/currency";
import { formatMoney, PLANS, priceSheet } from "@/shared/config/catalog";
import { Badge } from "@/shared/ui/badge";
import { PhoneFrame } from "@/shared/ui/phone-frame";
import { Button } from "@/shared/ui/button";
import { DEMO_WIDTHS, demoImage, demoKit } from "./demo";

/** Stable item ids, so the server-rendered example and the browser agree. */
function stableIds() {
  let n = 0;
  return () => `fern-home-${++n}`;
}

/** Illustrative scans per placement for the Little Fern Café example (labelled as demo data wherever shown). */
const DEMO_PLACEMENT_SCANS = [
  { key: "table", scans: 412 },
  { key: "window", scans: 168 },
  { key: "packaging", scans: 57 },
] as const;

/** One "After printing" demo (design kit__tile): what it does, a small labelled example, who gets it, a working link. */
function Tile({
  icon: Icon,
  title,
  text,
  demo,
  avail,
  cta,
  demoLabel,
  id,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  demo: ReactNode;
  avail: string;
  cta: { href: string; label: string };
  demoLabel: string;
  id: string;
}) {
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-surface p-3.5 sm:p-4.5">
      <div className="flex items-center justify-between gap-2">
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-accent text-accent-text ring-1 ring-accent-strong ring-inset">
          <Icon aria-hidden className="size-4.5" strokeWidth={1.9} />
        </span>
        <Badge variant="warning">{demoLabel}</Badge>
      </div>
      <h4 id={id} className="text-h3">
        {title}
      </h4>
      <p className="text-caption text-secondary-foreground">{text}</p>
      <div className="rounded-lg bg-stage p-3">{demo}</div>
      <p className="text-caption font-semibold text-secondary-foreground">{avail}</p>
      <Button asChild size="sm" className="mt-auto h-auto min-h-control-sm self-start py-1.5 max-sm:w-full max-sm:px-3">
        <Link href={cta.href} aria-describedby={id}>
          {cta.label}
          <ArrowRightIcon aria-hidden className="max-sm:hidden rtl:-scale-x-100" />
        </Link>
      </Button>
    </li>
  );
}

/*
 * HEY-212 design "Café Kit section" (CK-212-02–04, homepage frame; Handoff · Café Kit §1, Entitlements §1 and §3): the
 * Little Fern Café kit on the homepage, between Explore QR types and My QR codes. The journey: a menu (bring a link or
 * build one) → three print pieces on one QR with a live guest menu → after printing (phone test, destination monitoring,
 * placements), each a labelled demo with a working link. Plan and Print Pack rules come from the catalog, as Pricing and
 * the kit's review state them. Server-rendered only: no client code of its own. Design PR-22 / PR-23 add the shipped
 * menu operations: menus on a schedule (HEY-214), Sold out in one tap (HEY-215) and seasonal reprints (HEY-218).
 */
export async function CafeKitHomeSection() {
  const [t, tk, locale, format, currency] = await Promise.all([
    getTranslations("home.cafeKit"),
    getTranslations("cafeKit"),
    getLocale(),
    getFormatter(),
    getCurrency(),
  ]);
  const demo = await demoKit(locale);
  const menu = sampleHostedContent("menu", { id: stableIds(), timeZone: "UTC" });
  const sheet = priceSheet(currency);
  const money = (cents: number | null) => formatMoney(cents, currency);
  const top = Math.max(...DEMO_PLACEMENT_SCANS.map((p) => p.scans));
  const demoLabel = tk("stage.demo");

  return (
    <section aria-labelledby="home-cafe-kit" id="cafe-kit" className="reveal py-12 lg:py-18">
      <div className="flex min-w-0 flex-col gap-10 rounded-2xl border border-border bg-surface p-4 shadow-1 sm:p-8 lg:gap-14 lg:p-10">
        {/* Headline, intro and CTAs stay together, with the plan and Print Pack notes beside them on wide screens; the
            demo always gets the full width of its own row. */}
        <div className="grid min-w-0 gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] xl:gap-x-16 xl:gap-y-10">
          <div className="flex min-w-0 flex-col gap-6">
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-kicker text-accent-text uppercase">{tk("kicker")}</span>
                <Badge variant="accent">{t("badge")}</Badge>
              </div>
              <h2 id="home-cafe-kit" className="text-h1x text-balance">
                {t("title")}
              </h2>
              <p className="max-w-measure text-body-lg text-secondary-foreground">{t("lead")}</p>
            </div>
            {/* Both ways into the kit: one row when they fit, stacked when they don't. */}
            <nav aria-label={tk("paths.label")} className="flex flex-wrap gap-3">
              <Button
                asChild
                variant="primary"
                className="h-auto min-h-control grow justify-start py-2.5 text-start max-sm:px-4 max-sm:text-[0.875rem] sm:grow-0"
              >
                <Link href="/cafe-kit/link">
                  <LinkIcon aria-hidden />
                  <span className="[overflow-wrap:anywhere]">{tk("paths.link")}</span>
                </Link>
              </Button>
              <Button
                asChild
                className="h-auto min-h-control grow justify-start py-2.5 text-start max-sm:px-4 max-sm:text-[0.875rem] sm:grow-0"
              >
                <Link href="/cafe-kit/menu">
                  <UtensilsIcon aria-hidden />
                  <span className="[overflow-wrap:anywhere]">{tk("paths.menu")}</span>
                </Link>
              </Button>
            </nav>
          </div>

          {/* Entitlements next to the Hosted Menu CTA (Handoff · Entitlements §2–3): the same rules and catalog prices
              as Pricing and the kit's review. */}
          <dl className="flex flex-col gap-4 self-start rounded-xl bg-subtle p-4 text-caption sm:p-5 xl:mt-12">
            <div className="flex flex-col gap-0.5">
              <dt className="font-semibold">{t("plans.menuTitle")}</dt>
              <dd className="text-secondary-foreground">
                {t("plans.menu", { starter: money(sheet.starter), dyn: PLANS.starter.dyn, days: 7 })}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="font-semibold">{t("plans.filesTitle")}</dt>
              <dd className="text-secondary-foreground">
                {t("plans.files", { pack: money(sheet.printPack), packs: PLANS.studio.packs, single: money(sheet.single) })}
              </dd>
            </div>
          </dl>

          {/* The demo is a size container: the print set sits beside the menu only when both fit comfortably. */}
          <figure
            aria-labelledby="home-cafe-kit-example"
            className="@container flex min-w-0 flex-col gap-6 rounded-xl bg-stage p-4 sm:p-6 lg:p-8 xl:col-span-2"
          >
            <figcaption className="flex flex-wrap items-center justify-between gap-2">
              <span id="home-cafe-kit-example" className="text-label">
                {tk("example")}
              </span>
              <Badge>{demoLabel}</Badge>
            </figcaption>
            {/* Two columns when both fit (the demo is a size container): the phone with its full-demo link, and the print
                set. Narrower, they stack before either is squeezed. */}
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-8 @[46rem]:grid-cols-[minmax(0,20.5rem)_minmax(0,1fr)] @[46rem]:items-center @[46rem]:gap-10">
              {/* The guest's view, live and the main visual: the Hosted Menu page itself in the shared iPhone frame
                  (PhoneFrame). Its section links wrap and scroll the menu; the menu scrolls inside the screen, by touch too. */}
              <div className="mx-auto flex w-full max-w-[21rem] min-w-0 flex-col gap-3 @[46rem]:mx-0">
                <span className="text-caption text-secondary-foreground">{tk("stage.phone")}</span>
                <PhoneFrame>
                  <div
                    role="region"
                    aria-label={t("menuPreview")}
                    tabIndex={0}
                    className="min-h-0 flex-1 touch-pan-y [scrollbar-width:none] overflow-y-auto overscroll-contain focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ring [&_nav]:flex-wrap [&_nav]:overflow-visible"
                  >
                    <HostedPage content={menu} mode="public" />
                  </div>
                </PhoneFrame>
                <Link
                  href="/cafe-kit"
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 text-center text-[0.9375rem] font-semibold text-balance text-accent-text underline"
                >
                  {t("example")}
                  <ArrowRightIcon aria-hidden className="size-4 rtl:-scale-x-100" />
                </Link>
              </div>

              {/* The print set: one QR in three layouts, at their real relative sizes (width follows the finished width). */}
              <div className="flex min-w-0 flex-col gap-5 rounded-xl bg-surface p-4 sm:p-6">
                <span className="text-label">{tk("pieces.title")}</span>
                <ul
                  aria-label={tk("stage.pieces")}
                  className="grid min-w-0 grid-cols-2 items-end gap-x-4 gap-y-6 @[24rem]:flex @[24rem]:items-end @[24rem]:gap-6"
                >
                  {demo.pieces.map((p) => (
                    <li
                      key={p.piece}
                      // Physical proportions: each piece's share of the row is its finished width (100, 145.8, 148 mm).
                      style={{ flexGrow: p.width, flexBasis: 0 }}
                      className="flex min-w-0 flex-col items-center gap-2 text-center"
                    >
                      {/* The printed piece as a cached PNG from the kit's own renderer (srcset), so the page carries no
                          inline SVG for it and no script. */}
                      {/* eslint-disable-next-line @next/next/no-img-element -- dynamic, locale-captioned PNGs with their own srcset. */}
                      <img
                        src={demoImage(p.piece, locale, 320)}
                        srcSet={DEMO_WIDTHS.map((w) => `${demoImage(p.piece, locale, w)} ${w}w`).join(", ")}
                        sizes="(min-width: 1280px) 170px, (min-width: 640px) 28vw, 45vw"
                        width={320}
                        height={Math.round((320 * p.height) / p.width)}
                        alt={tk("stage.qr", { piece: p.name })}
                        loading="lazy"
                        decoding="async"
                        className="block h-auto w-full rounded-sm shadow-1"
                      />
                      <span className="flex flex-col gap-0.5">
                        <span className="text-[0.8125rem] leading-tight font-semibold [overflow-wrap:anywhere]">{p.name}</span>
                        <span className="text-micro text-muted-foreground">{p.dims}</span>
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="border-t border-border pt-4 text-caption text-secondary-foreground">{t("sameQr")}</p>
              </div>
            </div>
          </figure>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h3 className="text-h2">{t("after.title")}</h3>
            <Link href="/pricing" className="inline-flex min-h-11 items-center text-[0.875rem] font-semibold text-accent-text underline">
              {tk("after.pricingLink")}
            </Link>
          </div>
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-3">
            <Tile
              id="home-kit-schedule"
              icon={CalendarClockIcon}
              title={t("after.schedule.title")}
              text={t("after.schedule.text")}
              demoLabel={demoLabel}
              demo={
                <ul className="flex flex-col gap-1 text-caption">
                  <li className="flex justify-between gap-2">
                    <span>{t("after.schedule.breakfast")}</span>
                    <span className="text-muted-foreground">{t("after.schedule.until")}</span>
                  </li>
                  <li className="flex justify-between gap-2 font-semibold">
                    <span>{t("after.schedule.lunch")}</span>
                    <span className="rounded-full bg-success-soft px-2 text-success">{t("after.schedule.now")}</span>
                  </li>
                </ul>
              }
              avail={t("after.inPlans")}
              cta={{ href: "/pricing#pr-month", label: t("after.seePlans") }}
            />
            <Tile
              id="home-kit-soldout"
              icon={CircleSlashIcon}
              title={t("after.soldOut.title")}
              text={t("after.soldOut.text")}
              demoLabel={demoLabel}
              demo={
                <p className="flex flex-wrap items-center justify-between gap-2 text-caption">
                  <span className="text-muted-foreground line-through">{t("after.soldOut.dish")}</span>
                  <span className="rounded-full bg-warning-soft px-2 py-0.5 font-semibold">{t("after.soldOut.chip")}</span>
                </p>
              }
              avail={t("after.inPlans")}
              cta={{ href: "/pricing#pr-month", label: t("after.seePlans") }}
            />
            <Tile
              id="home-kit-test"
              icon={SmartphoneIcon}
              title={t("after.test.title")}
              text={t("after.test.text")}
              demoLabel={demoLabel}
              demo={
                <p className="flex flex-col gap-1 text-caption">
                  <span className="inline-flex items-center gap-1 self-start rounded-full bg-success-soft px-2 py-0.5 font-semibold text-success">
                    <CircleCheckIcon aria-hidden className="size-3.5" />
                    {t("after.test.chip")}
                  </span>
                  <span className="text-muted-foreground">
                    {t("after.test.line", { piece: demo.pieces[0]?.name ?? "", size: demo.pieces[0]?.dims ?? "" })}
                  </span>
                </p>
              }
              avail={t("after.test.avail")}
              cta={{ href: "/print/sample", label: t("after.test.cta") }}
            />
            <Tile
              id="home-kit-monitor"
              icon={BellRingIcon}
              title={t("after.monitor.title")}
              text={t("after.monitor.text")}
              demoLabel={demoLabel}
              demo={
                <p className="flex flex-col gap-1 text-caption">
                  <span className="inline-flex items-center gap-1 self-start rounded-full bg-success-soft px-2 py-0.5 font-semibold text-success">
                    <CircleCheckIcon aria-hidden className="size-3.5" />
                    {t("after.monitor.chip")}
                  </span>
                  <span className="text-muted-foreground">
                    <bdi dir="ltr">littlefern.coffee/menu</bdi> · {t("after.monitor.line")}
                  </span>
                </p>
              }
              avail={t("after.monitor.avail")}
              cta={{ href: "/pricing#pr-month", label: t("after.monitor.cta") }}
            />
            <Tile
              id="home-kit-seasonal"
              icon={LeafIcon}
              title={t("after.seasonal.title")}
              text={t("after.seasonal.text")}
              demoLabel={demoLabel}
              demo={
                <p className="flex flex-col gap-1 text-caption">
                  <span className="font-semibold">{t("after.seasonal.rev")}</span>
                  <span className="text-muted-foreground">
                    {t("after.seasonal.same")} · <bdi dir="ltr">hqr.to/fErn1</bdi>
                  </span>
                </p>
              }
              avail={t("after.seasonal.avail", { pack: money(sheet.printPack) })}
              cta={{ href: "/pricing#print-pack", label: t("after.seasonal.cta") }}
            />
            <Tile
              id="home-kit-placements"
              icon={MapPinIcon}
              title={t("after.placements.title")}
              text={t("after.placements.text")}
              demoLabel={demoLabel}
              demo={
                <ul aria-label={t("after.placements.chart")} className="flex flex-col gap-1.5">
                  {DEMO_PLACEMENT_SCANS.map((p) => (
                    <li key={p.key} className="grid grid-cols-[minmax(0,5.5rem)_minmax(0,1fr)_auto] items-center gap-2 text-caption">
                      <span className="truncate">{t(`after.placements.${p.key}`)}</span>
                      <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-surface">
                        {/* The bar is the demo number's share of the largest; data, not a design token. */}
                        <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.round((p.scans / top) * 100)}%` }} />
                      </span>
                      <b className="text-end tabular-nums">{format.number(p.scans)}</b>
                    </li>
                  ))}
                </ul>
              }
              avail={t("after.placements.avail", { dyn: PLANS.starter.dyn })}
              cta={{ href: "/cafe-kit/link", label: t("after.placements.cta") }}
            />
          </ul>
        </div>
      </div>
    </section>
  );
}
