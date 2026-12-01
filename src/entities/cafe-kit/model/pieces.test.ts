import { describe, expect, it } from "vitest";
import { layoutGeometry } from "@heyqr/qr-core";
import { designToLayout } from "@/entities/qr";
import { DEFAULT_KIT_BRAND, kitContrast, kitDesigns, KIT_PIECES } from "./pieces";

const en = { tableTent: "Scan for the menu\n{venue}", windowSticker: "Menu inside", counterCard: "{venue}\nToday’s menu, one scan away" };

describe("Café Kit pieces (HEY-211)", () => {
  const designs = kitDesigns({ brand: DEFAULT_KIT_BRAND, venue: "Little Fern Café", captions: en, fallback: en, model: "dynamic" });

  it("draws the handoff's finished sizes: table tent 100 × 140, counter card 148 × 105, sticker from a 90 mm code", () => {
    const g = KIT_PIECES.map((p) => layoutGeometry(designToLayout(designs[p])));
    expect([g[0]?.width, g[0]?.height]).toEqual([100, 140]);
    expect([g[2]?.width, g[2]?.height]).toEqual([148, 105]);
    const sticker = designToLayout(designs.windowSticker);
    expect(sticker.qrSize).toBe(90);
    expect(sticker.frameStyle).toBe("circle");
    expect(g[1]?.width).toBe(g[1]?.height);
  });

  it("shares one brand across the three pieces", () => {
    const layouts = KIT_PIECES.map((p) => designToLayout(designs[p]));
    expect(new Set(layouts.map((l) => l.colors.fg))).toEqual(new Set(["#1F5C45"]));
    expect(layouts.every((l) => l.unit === "mm")).toBe(true);
  });

  it("prints the café's name in the captions, or falls back when the caption font can't draw them", () => {
    expect(designs.tableTent.caption).toBe("Scan for the menu\nLittle Fern Café");
    const ar = { tableTent: "امسح للقائمة\n{venue}", windowSticker: "القائمة", counterCard: "{venue}" };
    const fallback = kitDesigns({ brand: DEFAULT_KIT_BRAND, venue: "مقهى", captions: ar, fallback: en, model: "dynamic" });
    expect(fallback.tableTent.caption).toBe("Scan for the menu");
    expect(fallback.windowSticker.caption).toBe("Menu inside");
  });

  it("checks the code's contrast against the 3:1 the scan check needs", () => {
    expect(kitContrast({ ink: "#1F5C45", paper: "#EEF6F0" }).ok).toBe(true);
    expect(kitContrast({ ink: "#C98B5B", paper: "#F3E7D7" }).ok).toBe(false);
  });
});
