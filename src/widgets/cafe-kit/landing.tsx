import { BellRingIcon, CheckIcon, ChevronRightIcon, LinkIcon, MapPinIcon, SmartphoneIcon, UtensilsIcon } from "lucide-react";
import { getImageProps } from "next/image";
import { getTranslations } from "next-intl/server";
import { HostedPage } from "@/entities/hosted-page";
import { sampleHostedContent } from "@/entities/qr/model/hosted";
import { KitPhone, KitStage } from "@/features/cafe-kit";
import { Link } from "@/i18n/navigation";
import { getCurrency } from "@/server/currency";
import { formatMoney, priceSheet } from "@/shared/config/catalog";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { demoKit } from "./demo";
import hennyArt from "./henny-480.webp";

const card = "flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-surface p-5 shadow-1";
/** Stable item ids, so the server-rendered example and the browser agree. */
function stableIds() {
  let n = 0;
  return () => `fern-${++n}`;
}

/*
 * Design HEY-211 · 1–2 "Café Kit landing": the Little Fern Café example (three pieces, the guest's phone), both entry
 * paths, what's in the kit with the exact sizes, what keeps working after printing, and the catalog's prices (no Café
 * Kit price: the code's usual price plus one Print Pack).
 */
export async function CafeKitLanding({
  locale,
  resume,
  empty,
}: {
  locale: string;
  resume?: { href: string; name: string; step: string } | null;
  /** HEY-217: signed in without any kit: Henny's empty state, with both ways to start. */
  empty?: boolean;
}) {
  const [t, demo, currency] = await Promise.all([getTranslations("cafeKit"), demoKit(locale), getCurrency()]);
  const sheet = priceSheet(currency);
  const money = (cents: number | null) => formatMoney(cents, currency);
  const menu = sampleHostedContent("menu", { id: stableIds(), timeZone: "UTC" });
  const paths = [
    { href: "/cafe-kit/link", icon: LinkIcon, title: t("paths.link"), sub: t("paths.linkSub") },
    { href: "/cafe-kit/menu", icon: UtensilsIcon, title: t("paths.menu"), sub: t("paths.menuSub") },
  ];
  const after = [
    { key: "test", icon: SmartphoneIcon },
    { key: "monitor", icon: BellRingIcon },
    { key: "placements", icon: MapPinIcon },
  ] as const;
  const list = (s: string) => s.split("|");

  return (
    <div className="flex flex-col gap-14">
      <section aria-labelledby="kit-title" className="grid min-w-0 items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-kicker text-accent-text">{t("kicker")}</span>
            <Badge>{t("example")}</Badge>
          </div>
          <h1 id="kit-title" className="text-display text-balance">
            {t("title")}
          </h1>
          <p className="max-w-measure text-body-lg text-secondary-foreground">{t("lead")}</p>
          {resume ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-selected-border bg-selected p-3.5">
              <span className="flex min-w-0 flex-col">
                <b className="text-[0.9375rem]">{t("resume.title")}</b>
                <span className="text-caption [overflow-wrap:anywhere] text-secondary-foreground">
                  {t("resume.text", { name: resume.name, step: resume.step })}
                </span>
              </span>
              <Button asChild variant="primary" size="sm">
                <Link href={resume.href}>{t("resume.action")}</Link>
              </Button>
            </div>
          ) : null}
          {empty ? <EmptyKit title={t("empty.title")} text={t("empty.text")} alt={t("empty.alt")} /> : null}
          <nav aria-label={t("paths.label")} className="flex flex-col gap-3">
            {paths.map(({ href, icon: Icon, title, sub }) => (
              <Link
                key={href}
                href={href}
                className="group flex min-h-16 items-center gap-3.5 rounded-xl border border-border bg-surface p-3.5 shadow-control hover:border-border-hover hover:bg-subtle"
              >
                <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground">
                  <Icon aria-hidden className="size-5" />
                </span>
                <span className="flex min-w-0 grow flex-col">
                  <b className="text-[1rem] [overflow-wrap:anywhere]">{title}</b>
                  <span className="text-caption text-secondary-foreground">{sub}</span>
                </span>
                <ChevronRightIcon aria-hidden className="size-5 shrink-0 text-muted-foreground rtl:-scale-x-100" />
              </Link>
            ))}
          </nav>
          <ul className="flex flex-col gap-1.5 text-[0.875rem]">
            {(["sizes", "oneLink", "after"] as const).map((k) => (
              <li key={k} className="flex items-start gap-2">
                <CheckIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
                {t(`points.${k}`)}
              </li>
            ))}
          </ul>
        </div>
        <KitStage
          demo
          value={demo.value}
          pieces={demo.pieces.map((p) => ({ piece: p.piece, name: p.name, dims: p.dims, layout: p.layout }))}
          phone={
            <KitPhone address={demo.address} label={t("stage.phone")}>
              <HostedPage content={menu} mode="preview" />
            </KitPhone>
          }
        />
      </section>

      <section aria-labelledby="kit-pieces" className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h2 id="kit-pieces" className="text-h2">
            {t("pieces.title")}
          </h2>
          <p className="text-secondary-foreground">{t("pieces.lead")}</p>
        </div>
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-3">
          {demo.pieces.map((p) => (
            <li key={p.piece} className={card}>
              <b className="text-h3 [overflow-wrap:anywhere]">{p.name}</b>
              <span className="text-label text-accent-text">{t("pieces.bleed", { w: p.w, h: p.h })}</span>
              <p className="text-caption text-secondary-foreground">{t(`pieces.${p.piece}.use`)}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="kit-after" className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="kit-after" className="text-h2">
            {t("after.title")}
          </h2>
          <Link href="/pricing#print-pack" className="text-[0.875rem] font-semibold text-accent-text underline">
            {t("after.pricingLink")}
          </Link>
        </div>
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-3">
          {after.map(({ key, icon: Icon }) => (
            <li key={key} className={card}>
              <Icon aria-hidden className="size-5 text-accent-text" />
              <b className="text-[1rem]">{t(`after.${key}.title`)}</b>
              <p className="text-caption text-secondary-foreground">{t(`after.${key}.text`)}</p>
              <span className="mt-auto text-caption font-semibold text-secondary-foreground">{t(`after.${key}.avail`)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="kit-pricing" className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h2 id="kit-pricing" className="text-h2">
            {t("pricing.title")}
          </h2>
          <p className="text-secondary-foreground">{t("pricing.lead")}</p>
        </div>
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
          {(["dynamic", "static"] as const).map((k) => (
            <li key={k} className={cn(card, k === "dynamic" && "border-selected-border")}>
              <div className="flex flex-wrap items-center gap-2">
                <b className="text-h3">{t(`pricing.${k}.title`)}</b>
                {k === "dynamic" ? <Badge variant="accent">{t("pricing.dynamic.badge")}</Badge> : null}
              </div>
              <span className="text-h2">
                {k === "dynamic"
                  ? t("pricing.dynamic.price", { price: money(sheet.starter) })
                  : t("pricing.static.price", { price: money((sheet.single ?? 0) + (sheet.printPack ?? 0)) })}
              </span>
              <span className="text-caption text-secondary-foreground">
                {k === "dynamic"
                  ? t("pricing.dynamic.sub", { pack: money(sheet.printPack) })
                  : t("pricing.static.sub", { single: money(sheet.single), pack: money(sheet.printPack) })}
              </span>
              <ul className="flex flex-col gap-1.5 text-[0.875rem]">
                {list(t(`pricing.${k}.items`)).map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <CheckIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
                    {item}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/**
 * HEY-217 design "Café Kit empty state" (MO217-01): Henny, compact, with one line on what the kit is. The two ways to
 * start are the page's own entry links right below, so the next action is never only in the picture.
 */
function EmptyKit({ title, text, alt }: { title: string; text: string; alt: string }) {
  const { props: image } = getImageProps({ src: hennyArt, alt, width: 96, sizes: "96px" });
  return (
    <section aria-labelledby="kit-empty" className="flex items-center gap-4 rounded-xl border border-border bg-surface p-4 shadow-1">
      {/* eslint-disable-next-line @next/next/no-img-element -- props come from next/image's getImageProps (optimized srcset). */}
      <img {...image} alt={image.alt} className="h-auto w-18 shrink-0 sm:w-24" decoding="async" />
      <span className="flex min-w-0 flex-col gap-1">
        <h2 id="kit-empty" className="text-h3">
          {title}
        </h2>
        <p className="text-caption text-secondary-foreground">{text}</p>
      </span>
    </section>
  );
}
