import { describe, expect, it } from "vitest";
import { composeLayout, contrastRatio, layoutGeometry } from "@heyqr/qr-core";
import { decodeSvg } from "@heyqr/qr-core/verify";
import { designToLayout } from "@/entities/qr";
import { DEFAULT_KIT_BRAND, kitDesigns, KIT_PIECES } from "./pieces";
import { isKitSeason, KIT_SEASONS, SEASON_COLORS, seasonDesigns } from "./seasons";

/* HEY-218 seasonal artwork: only the look changes; every piece keeps its size and reads back its own link. */
const en = { tableTent: "Scan for the menu\n{venue}", windowSticker: "Menu inside", counterCard: "{venue}\nToday’s menu" };
const winterWords = { tableTent: "Warm drinks inside\n{venue}", windowSticker: "Warm menu", counterCard: "{venue}\nWarm drinks inside" };
const venue = "Little Fern Café";
const launch = kitDesigns({ brand: DEFAULT_KIT_BRAND, venue, captions: en, fallback: en, model: "dynamic" });
const logo = { kind: "none" } as const;

describe("Café Kit seasons (HEY-218)", () => {
  it("knows its seasons", () => {
    expect(KIT_SEASONS).toEqual(["winter", "spring"]);
    expect(isKitSeason("winter")).toBe(true);
    expect(isKitSeason("summer")).toBe(false);
  });

  it.each(KIT_SEASONS)("%s keeps every piece's finished size and has at least 3:1 contrast", (season) => {
    const designs = seasonDesigns({ season, logo, venue, captions: winterWords, fallback: winterWords, model: "dynamic" });
    for (const p of KIT_PIECES) {
      const a = layoutGeometry(designToLayout(launch[p]));
      const b = layoutGeometry(designToLayout(designs[p]));
      expect([b.width, b.height]).toEqual([a.width, a.height]);
      expect(designToLayout(designs[p]).qrSize).toBe(designToLayout(launch[p]).qrSize);
      expect(designs[p].pattern).toBe("leaf");
    }
    expect(contrastRatio(SEASON_COLORS[season].ink, SEASON_COLORS[season].paper)).toBeGreaterThanOrEqual(3);
  });

  it("prints the season's words with the café's name, and keeps the owner's logo", () => {
    const withLogo = { kind: "image", href: "data:image/png;base64,iVBORw0KGgo=" } as const;
    const designs = seasonDesigns({
      season: "winter",
      logo: withLogo,
      venue,
      captions: winterWords,
      fallback: winterWords,
      model: "dynamic",
    });
    expect(designs.tableTent.caption).toBe("Warm drinks inside\nLittle Fern Café");
    expect(designs.windowSticker.caption).toBe("Warm menu");
    expect(designs.tableTent.logo).toEqual(withLogo);
    expect(designs.tableTent.fg).toBe("#7A2232");
  });

  it.each(KIT_SEASONS)(
    "every %s piece decodes to exactly its own link (the kit's and a placement's)",
    async (season) => {
      const designs = seasonDesigns({ season, logo, venue, captions: winterWords, fallback: winterWords, model: "dynamic" });
      for (const value of ["https://hqr.to/fErn1", "https://hqr.to/fT01a"])
        for (const p of KIT_PIECES) {
          const composed = composeLayout(designToLayout(designs[p]), value);
          expect(composed.scan.ok).toBe(true);
          expect(await decodeSvg(composed.svg)).toBe(value);
        }
    },
    60_000,
  );
});
