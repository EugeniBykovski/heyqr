import "server-only";
import { layoutGeometry } from "@heyqr/qr-core";
import { getFormatter } from "next-intl/server";
import { env } from "@/env";
import { routing } from "@/i18n/routing";
import { DEFAULT_KIT_BRAND, KIT_PIECES, kitDesigns, type KitPiece } from "@/entities/cafe-kit";
import { designToLayout, SAMPLE_LOGO } from "@/entities/qr";
import { kitWords } from "@/server/cafe-kit/service";
import { previewShortLink } from "@/shared/lib/short-link";

/** The image widths the homepage's Café Kit section uses (its srcset); the demo route renders only these. */
export const DEMO_WIDTHS = [160, 240, 320, 480, 640] as const;

/** The demo piece image for a width, in the page's language (HEY-212, /api/cafe-kit/demo/<piece>). */
export const demoImage = (piece: string, locale: string, w: number) => `/api/cafe-kit/demo/${piece}?locale=${locale}&w=${w}`;

/** A length in mm as people read it in their language ("145,8"). */
export async function mmNumber(locale?: string) {
  const known = routing.locales.find((l) => l === locale);
  const f = await getFormatter(known ? { locale: known } : undefined);
  return (v: number) => f.number(v, { maximumFractionDigits: 1 });
}

/** Finished size as people read it in their language ("145,8 × 145,8 mm"). */
export async function mmSize(width: number, height: number) {
  const n = await mmNumber();
  return `${n(width)} × ${n(height)} mm`;
}

/**
 * The Little Fern Café example (design HEY-211 · 1): the three pieces with the café's logo and colours, drawn by the
 * kit's own definition. Its code holds the preview short link, which opens nothing; it is labelled as demo data and
 * never saved, so the example stays apart from anyone's own kit.
 */
export async function demoKit(locale: string) {
  const words = await kitWords(locale);
  const designs = kitDesigns({
    brand: { ...DEFAULT_KIT_BRAND, logo: { kind: "image", href: SAMPLE_LOGO } },
    venue: "Little Fern Café",
    captions: words.captions,
    fallback: words.fallback,
    model: "dynamic",
  });
  const n = await mmNumber(locale);
  const pieces = KIT_PIECES.map((piece: KitPiece) => {
    const layout = designToLayout(designs[piece]);
    const g = layoutGeometry(layout);
    return {
      piece,
      name: words.names[piece],
      layout,
      width: g.width,
      height: g.height,
      w: n(g.width),
      h: n(g.height),
      dims: `${n(g.width)} × ${n(g.height)} mm`,
    };
  });
  const value = previewShortLink(env.NEXT_PUBLIC_SHORT_LINK_BASE);
  return { pieces, value, address: value.replace(/^https?:\/\//, "") };
}
