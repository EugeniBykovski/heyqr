import { ArrowRightIcon, BellRingIcon, LinkIcon, QrCodeIcon, SmartphoneIcon, UtensilsIcon } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { HostedPage } from "@/entities/hosted-page";
import { sampleHostedContent } from "@/entities/qr/model/hosted";
import { Link } from "@/i18n/navigation";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { DEMO_WIDTHS, demoImage, demoKit } from "./demo";

/** Stable item ids, so the server-rendered example and the browser agree. */
function stableIds() {
  let n = 0;
  return () => `fern-home-${++n}`;
}

/*
 * HEY-212 design "Café Kit section" (CK-212-02–04, Handoff §1): the Little Fern Café kit on the homepage, between
 * Explore QR types and My QR codes. Static marketing: the three pieces side by side (no switcher), the guest's phone,
 * both ways into the kit and what holds after printing. Server-rendered only (no client code of its own); prices stay
 * in the kit's review, where the account's plan and allowances are known.
 */
export async function CafeKitHomeSection() {
  const [t, tk, locale] = await Promise.all([getTranslations("home.cafeKit"), getTranslations("cafeKit"), getLocale()]);
  const demo = await demoKit(locale);
  const menu = sampleHostedContent("menu", { id: stableIds(), timeZone: "UTC" });
  const facts = [
    { key: "oneQr", icon: QrCodeIcon },
    { key: "test", icon: SmartphoneIcon },
    { key: "monitor", icon: BellRingIcon },
  ] as const;
  return (
    <section aria-labelledby="home-cafe-kit" id="cafe-kit" className="reveal py-12 lg:py-18">
      <div className="grid min-w-0 gap-8 rounded-2xl border border-border bg-surface p-4 shadow-1 sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-10 lg:p-8">
        <div className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-kicker text-accent-text uppercase">{tk("kicker")}</span>
            <Badge variant="accent">{t("badge")}</Badge>
          </div>
          <h2 id="home-cafe-kit" className="text-h1x text-balance">
            {t("title")}
          </h2>
          <p className="max-w-measure text-body-lg text-secondary-foreground">{t("lead")}</p>
          {/* Both ways into the kit; they stack when there's no room side by side. */}
          <nav aria-label={tk("paths.label")} className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
            <Button
              asChild
              variant="primary"
              className="h-auto min-h-control justify-start py-2.5 text-start max-sm:px-4 max-sm:text-[0.875rem] sm:justify-center"
            >
              <Link href="/cafe-kit/link">
                <LinkIcon aria-hidden />
                <span className="[overflow-wrap:anywhere]">{tk("paths.link")}</span>
              </Link>
            </Button>
            <Button
              asChild
              className="h-auto min-h-control justify-start py-2.5 text-start max-sm:px-4 max-sm:text-[0.875rem] sm:justify-center"
            >
              <Link href="/cafe-kit/menu">
                <UtensilsIcon aria-hidden />
                <span className="[overflow-wrap:anywhere]">{tk("paths.menu")}</span>
              </Link>
            </Button>
          </nav>
          <ul className="flex flex-col gap-3">
            {facts.map(({ key, icon: Icon }) => (
              <li key={key} className="flex items-start gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-md bg-accent text-accent-text ring-1 ring-accent-strong ring-inset">
                  <Icon aria-hidden className="size-4.5" strokeWidth={1.9} />
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <b className="text-[0.9375rem]">{t(`facts.${key}.title`)}</b>
                  <span className="text-caption text-secondary-foreground">{t(`facts.${key}.text`)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <figure className="flex min-w-0 flex-col gap-4 rounded-xl bg-stage p-4 sm:p-5">
          <figcaption className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-label">{tk("example")}</span>
            <Badge>{tk("stage.demo")}</Badge>
          </figcaption>
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] items-center gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,12.5rem)]">
            <ul aria-label={tk("stage.pieces")} className="grid min-w-0 grid-cols-3 items-end gap-2 sm:gap-3">
              {demo.pieces.map((p) => (
                <li key={p.piece} className="flex min-w-0 flex-col items-center gap-1.5 text-center">
                  <div className="grid aspect-[3/4] w-full place-items-center rounded-lg bg-surface p-1.5 sm:p-2">
                    {/* The printed piece as an image (a cached PNG from the kit's own renderer, sized by srcset), so the
                        page carries no inline SVG for it and no script. */}
                    {/* eslint-disable-next-line @next/next/no-img-element -- dynamic, locale-captioned PNGs with their own srcset. */}
                    <img
                      src={demoImage(p.piece, locale, 320)}
                      srcSet={DEMO_WIDTHS.map((w) => `${demoImage(p.piece, locale, w)} ${w}w`).join(", ")}
                      sizes="(min-width: 1440px) 190px, (min-width: 1024px) 14vw, (min-width: 640px) 22vw, 30vw"
                      width={320}
                      height={Math.round((320 * p.height) / p.width)}
                      alt={tk("stage.qr", { piece: p.name })}
                      loading="lazy"
                      decoding="async"
                      className="block size-full object-contain"
                    />
                  </div>
                  <span className="text-[0.75rem] leading-tight font-semibold [overflow-wrap:anywhere] sm:text-[0.8125rem]">{p.name}</span>
                  <span className="text-micro text-muted-foreground">{p.dims}</span>
                </li>
              ))}
            </ul>
            <div aria-hidden className="mx-auto w-full max-w-[12.5rem] max-sm:hidden">
              <div className="aspect-[9/17] rounded-[2.25rem] bg-inverse p-2 shadow-2">
                <div className="h-full overflow-hidden rounded-[1.75rem] bg-surface">
                  <HostedPage content={menu} mode="preview" />
                </div>
              </div>
            </div>
          </div>
          <p className="text-caption text-secondary-foreground">{t("same")}</p>
          <Link
            href="/cafe-kit"
            className="inline-flex min-h-11 items-center gap-1.5 self-start text-[0.9375rem] font-semibold text-accent-text underline"
          >
            {t("example")}
            <ArrowRightIcon aria-hidden className="size-4 rtl:-scale-x-100" />
          </Link>
        </figure>
      </div>
    </section>
  );
}
