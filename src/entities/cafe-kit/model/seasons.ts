import type { CenterLogo, EditorDesign } from "@/entities/qr";
import { kitDesigns, type KitCaptions, type KitPiece } from "./pieces";

/*
 * HEY-218 seasonal reprints (design "Café Kit · Menu operations & seasonal reprints", HEY-218 · 1–2, PR-17–19 and the
 * handoff's "Seasonal reprint" rule): ready-made seasonal artwork for the kit's three pieces. A season changes only the
 * look (colours, the printed words, leaf-shaped modules and eyes); sizes, the QR link, the destination, the menu and
 * placements stay as they are. The owner's logo is kept.
 */

export const KIT_SEASONS = ["winter", "spring"] as const;
export type KitSeason = (typeof KIT_SEASONS)[number];
export const isKitSeason = (v: unknown): v is KitSeason => typeof v === "string" && (KIT_SEASONS as readonly string[]).includes(v);

/** Design SEA: Winter 2026 burgundy on cream, Spring 2027 green on pale green (QR data colours, not UI tokens). */
export const SEASON_COLORS: Record<KitSeason, { ink: string; paper: string }> = {
  winter: { ink: "#7A2232", paper: "#FBF6EC" },
  spring: { ink: "#3E6B3A", paper: "#F1F7E8" },
};

/** The seasonal designs of the three pieces: the kit's pieces in the season's colours and words, with leaf shapes. */
export function seasonDesigns(input: {
  season: KitSeason;
  logo: CenterLogo;
  venue: string;
  captions: KitCaptions;
  fallback: KitCaptions;
  model: EditorDesign["model"];
}): Record<KitPiece, EditorDesign> {
  const designs = kitDesigns({
    brand: { ...SEASON_COLORS[input.season], logo: input.logo },
    venue: input.venue,
    captions: input.captions,
    fallback: input.fallback,
    model: input.model,
  });
  const leaf = (d: EditorDesign): EditorDesign => ({ ...d, pattern: "leaf", eyeFrame: "leaf", eyeBall: "leaf" });
  return { tableTent: leaf(designs.tableTent), windowSticker: leaf(designs.windowSticker), counterCard: leaf(designs.counterCard) };
}

/**
 * What a saved revision is called in the layout history: the kit's design before any seasonal reprint (launch), a
 * season, or the owner's own edits made in the editor between reprints (edited).
 */
export type KitRevisionLabel = "launch" | "edited" | KitSeason;
