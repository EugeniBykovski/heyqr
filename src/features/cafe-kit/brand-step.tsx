"use client";

import { luminance } from "@heyqr/qr-core";
import { ArrowRightIcon, CheckIcon, CircleAlertIcon, CircleCheckIcon, XIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState, useTransition } from "react";
import {
  KIT_INKS,
  KIT_PAPERS,
  KIT_PIECES,
  kitContrast,
  kitDesigns,
  type KitBrand,
  type KitCaptions,
  type KitPiece,
} from "@/entities/cafe-kit";
import { designToLayout, QrPreview, SAMPLE_LOGO } from "@/entities/qr";
import { LogoFeedback, LogoUploadTile, readImagePalette, type LogoFeedbackState } from "@/features/qr-editor";
import { useRouter } from "@/i18n/navigation";
import { saveKitBrandAction } from "@/server/actions/cafe-kit";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";

function Swatches({
  label,
  colors,
  value,
  onPick,
  name,
}: {
  label: string;
  colors: readonly string[];
  value: string;
  onPick: (hex: string) => void;
  name: (hex: string) => string;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {colors.map((hex) => {
        const on = hex.toUpperCase() === value.toUpperCase();
        return (
          <button
            key={hex}
            type="button"
            aria-pressed={on}
            aria-label={name(hex)}
            onClick={() => onPick(hex)}
            // The swatch is the customer's colour (QR data), so it is set inline, not from a UI token.
            style={{ backgroundColor: hex }}
            className={cn(
              "grid size-11 place-items-center rounded-full border border-border-strong shadow-control",
              on && "outline-2 outline-offset-2 outline-ring",
            )}
          >
            {on ? <CheckIcon aria-hidden className={cn("size-4", luminance(hex) > 0.4 ? "text-ink" : "text-white")} /> : null}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Design HEY-211 · 5–6 "Logo and colors": one logo and one pair of colours for all three pieces, colours suggested from
 * the logo, and the contrast the code needs (3:1, the scan check's rule) checked live. The previews are the pieces
 * themselves, drawn by the same renderer as every file.
 */
export function BrandStep({
  kitId,
  initial,
  venue,
  captions,
  fallback,
  model,
  value,
  names,
}: {
  kitId: string;
  initial: KitBrand;
  venue: string;
  captions: KitCaptions;
  fallback: KitCaptions;
  model: "static" | "dynamic";
  value: string;
  names: Record<KitPiece, string>;
}) {
  const t = useTranslations("cafeKit.brand");
  const locale = useLocale();
  const router = useRouter();
  const [brand, setBrand] = useState<KitBrand>(initial);
  const [palette, setPalette] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<LogoFeedbackState>(null);
  const [failed, setFailed] = useState(false);
  const [saving, start] = useTransition();
  const contrast = kitContrast(brand);
  const layouts = useMemo(() => {
    const d = kitDesigns({ brand, venue, captions, fallback, model });
    return KIT_PIECES.map((p) => ({ piece: p, layout: designToLayout(d[p]) }));
  }, [brand, venue, captions, fallback, model]);

  const applyLogo = async (href: string) => {
    setBrand((b) => ({ ...b, logo: { kind: "image", href } }));
    const colors = await readImagePalette(href).catch(() => []);
    setPalette(colors);
    // The darkest logo colour that keeps the code readable on the current background becomes the code colour.
    const ink = [...colors].sort((a, b) => luminance(a) - luminance(b)).find((c) => kitContrast({ ink: c, paper: brand.paper }).ok);
    if (ink) setBrand((b) => ({ ...b, ink }));
  };

  const save = () => {
    if (!contrast.ok) return;
    start(async () => {
      setFailed(false);
      const r = await saveKitBrandAction({ kitId, ink: brand.ink, paper: brand.paper, logo: brand.logo, locale }).catch(() => null);
      if (!r?.ok) return setFailed(true);
      router.push(`/cafe-kit/${kitId}/preview`);
    });
  };

  const inks = [...new Set([...palette.filter((c) => luminance(c) < 0.45), ...KIT_INKS].map((c) => c.toUpperCase()))].slice(0, 8);
  const papers = [...new Set([...palette.filter((c) => luminance(c) > 0.6), ...KIT_PAPERS].map((c) => c.toUpperCase()))].slice(0, 6);
  return (
    <div className="grid min-w-0 gap-8 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h2 className="text-label">{t("logo")}</h2>
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-20">
              <LogoUploadTile
                selected={brand.logo.kind === "image"}
                label={t("logo")}
                onLogo={(href) => void applyLogo(href)}
                onFeedback={setFeedback}
              />
            </div>
            {/* Design CK-211-06: the uploaded logo itself and how many colours were read from it. */}
            {brand.logo.kind === "image" ? (
              <span className="flex items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- a local data URL or the owner's stored logo */}
                <img
                  src={brand.logo.href}
                  alt={t("logoAlt")}
                  width={48}
                  height={48}
                  className="size-12 rounded-md border border-border bg-surface object-contain p-1"
                />
                {palette.length ? (
                  <span className="text-caption text-secondary-foreground">{t("colorsFound", { count: palette.length })}</span>
                ) : null}
              </span>
            ) : null}
            {brand.logo.kind === "image" ? (
              <Button variant="ghost" size="sm" onClick={() => setBrand((b) => ({ ...b, logo: { kind: "none" } }))}>
                <XIcon aria-hidden />
                {t("remove")}
              </Button>
            ) : (
              <Button variant="secondary" size="sm" onClick={() => void applyLogo(SAMPLE_LOGO)}>
                {t("sample")}
              </Button>
            )}
          </div>
          <LogoFeedback feedback={feedback} />
        </div>
        <div className="flex flex-col gap-2">
          <h2 className="text-label">{t("ink")}</h2>
          <Swatches
            label={t("ink")}
            colors={inks}
            value={brand.ink}
            onPick={(ink) => setBrand((b) => ({ ...b, ink }))}
            name={(hex) => t("swatch", { hex })}
          />
        </div>
        <div className="flex flex-col gap-2">
          <h2 className="text-label">{t("paper")}</h2>
          <Swatches
            label={t("paper")}
            colors={papers}
            value={brand.paper}
            onPick={(paper) => setBrand((b) => ({ ...b, paper }))}
            name={(hex) => t("swatch", { hex })}
          />
        </div>
        <p role="status" aria-live="polite" className="flex flex-wrap items-center gap-2 text-caption">
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold",
              contrast.ok ? "bg-success-soft text-success" : "bg-danger-soft text-danger",
            )}
          >
            {contrast.ok ? <CircleCheckIcon aria-hidden className="size-3.5" /> : <CircleAlertIcon aria-hidden className="size-3.5" />}
            {contrast.ok ? t("contrastOk") : t("contrastLow")}
          </span>
          <span className="text-muted-foreground">{t("contrastSub", { ratio: contrast.ratio })}</span>
        </p>
        {failed ? (
          <p role="alert" className="rounded-lg bg-danger-soft p-3 text-caption text-danger">
            {t("failed")}
          </p>
        ) : null}
        <Button variant="primary" className="self-start" disabled={!contrast.ok} loading={saving} loadingText={t("saving")} onClick={save}>
          {t("continue")}
          <ArrowRightIcon aria-hidden className="rtl:-scale-x-100" />
        </Button>
      </div>
      <ul className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-3 xl:sticky xl:top-24 xl:self-start">
        {layouts.map(({ piece, layout }) => (
          <li key={piece} className="flex min-w-0 flex-col items-center gap-2 rounded-xl border border-border bg-stage p-3">
            <div className="grid aspect-square w-full place-items-center">
              <QrPreview layout={layout} value={value} label={names[piece]} className="size-full" />
            </div>
            <span className="text-caption font-semibold [overflow-wrap:anywhere]">{names[piece]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
