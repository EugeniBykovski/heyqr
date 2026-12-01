import { contrastRatio, unsupportedCaptionChars } from "@heyqr/qr-core";
import { DEFAULT_DESIGN, designToLayout, type CenterLogo, type EditorDesign } from "@/entities/qr";

/*
 * HEY-211 Café Kit (design "Café Kit & QR after printing", HEY-211 · 1–14, Developer handoff §2): three print pieces
 * that share one QR code, one menu destination, one logo and one pair of brand colours. The sizes are the handoff's:
 * table tent 100 × 140 mm (62 mm code), window sticker from a 90 mm code in the circle frame, counter card 148 × 105 mm
 * (70 mm code); every piece is printed with 3 mm bleed (Print Pack defaults). One definition for the server (it writes
 * the layouts), the previews and the tests.
 */

export const KIT_PIECES = ["tableTent", "windowSticker", "counterCard"] as const;
export type KitPiece = (typeof KIT_PIECES)[number];

/** Print bleed on every side, mm (the Print Pack default, DEFAULT_PRINT_SETTINGS.bleed). */
export const KIT_BLEED_MM = 3;

/** The kit's brand: code and text colour (ink), background (paper) and the centre logo. */
export type KitBrand = { ink: string; paper: string; logo: CenterLogo };

/** Design "Code and text color" and "Background" swatches (QR data, not UI tokens). */
export const KIT_INKS = ["#1F5C45", "#3B2A20", "#8C4A2F", "#0D0D12", "#C98B5B"] as const;
export const KIT_PAPERS = ["#EEF6F0", "#FBF6EC", "#FFFFFF", "#F3E7D7"] as const;
/** Little Fern Café's colours: the demo and every new kit start with them. */
export const DEFAULT_KIT_BRAND: KitBrand = { ink: "#1F5C45", paper: "#EEF6F0", logo: { kind: "none" } };
/** The window sticker's ring of colour sits on white vinyl (design: the sticker's background is white). */
const STICKER_GROUND = "#FFFFFF";

/** The code needs 3:1 between modules and background (qr-core MIN_CONTRAST); 4.5:1 reads as "scans reliably". */
export const KIT_MIN_CONTRAST = 3;
export function kitContrast(brand: Pick<KitBrand, "ink" | "paper">) {
  const ratio = contrastRatio(brand.ink, brand.paper);
  return { ratio: Math.round(ratio * 10) / 10, ok: ratio >= KIT_MIN_CONTRAST, strong: ratio >= 4.5 };
}

/** The printed words of each piece: "{venue}" is the café's name. */
export type KitCaptions = { tableTent: string; windowSticker: string; counterCard: string };

/** A piece's design in the editor model, so the kit is drawn, saved and edited like any other layout. */
export function kitDesign(piece: KitPiece, brand: KitBrand, caption: string, model: EditorDesign["model"]): EditorDesign {
  const base: EditorDesign = {
    ...DEFAULT_DESIGN,
    model,
    fg: brand.ink,
    bg: brand.paper,
    logo: brand.logo,
    logoSize: 0.22,
    captionFont: "dm",
    captionWeight: 700,
    designMode: "custom",
  };
  if (piece === "tableTent")
    return {
      ...base,
      preset: "vertical",
      pattern: "dot",
      eyeFrame: "circle",
      eyeBall: "circle",
      size: { unit: "mm", qr: 62, width: 100, height: 140 },
      cardSize: { width: 100, height: 140 },
      caption,
      captionSize: 14,
      captionAlign: "center",
    };
  if (piece === "windowSticker")
    return {
      ...base,
      preset: "frame",
      frameStyle: "circle",
      pattern: "rounded",
      eyeFrame: "cushion",
      eyeBall: "rounded",
      bg: STICKER_GROUND,
      frameColor: brand.ink,
      frameTextColor: brand.paper,
      size: { unit: "mm", qr: 90, width: 90, height: 90 },
      caption,
      captionSize: 12,
    };
  return {
    ...base,
    preset: "horizontal",
    pattern: "rounded",
    eyeFrame: "rounded",
    eyeBall: "rounded",
    size: { unit: "mm", qr: 70, width: 148, height: 105 },
    cardSize: { width: 148, height: 105 },
    caption,
    captionSize: 13,
    captionAlign: "left",
  };
}

/** The frame text has room for 16 characters (FRAME_TEXT_MAX); captions have 2 lines of 80. */
const fill = (text: string, venue: string) => text.replaceAll("{venue}", venue).trim();

/**
 * The kit's three designs. Captions are in the owner's language when the caption font can draw them (Latin and
 * Cyrillic, HEY-181), otherwise in the fallback language; a venue name the font can't draw is left out.
 */
export function kitDesigns(input: {
  brand: KitBrand;
  venue: string;
  captions: KitCaptions;
  fallback: KitCaptions;
  model: EditorDesign["model"];
}): Record<KitPiece, EditorDesign> {
  const make = (piece: KitPiece) => {
    const tries = [
      fill(input.captions[piece], input.venue),
      fill(input.fallback[piece], input.venue),
      fill(input.fallback[piece], "").replace(/\n\s*$/, ""),
    ];
    for (const caption of tries) {
      const d = kitDesign(piece, input.brand, caption, input.model);
      if (unsupportedCaptionChars(designToLayout(d)).length === 0) return d;
    }
    return kitDesign(piece, input.brand, "", input.model);
  };
  return { tableTent: make("tableTent"), windowSticker: make("windowSticker"), counterCard: make("counterCard") };
}

/** The piece a saved layout of a kit is, from its place in the kit (sort order 0–2). */
export const kitPieceAt = (index: number): KitPiece | undefined => KIT_PIECES[index];
