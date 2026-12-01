import { composeLayout, encodePayload } from "@heyqr/qr-core";
import { decodeSvg } from "@heyqr/qr-core/verify";
import { describe, expect, it } from "vitest";
import { designToLayout, directContent, type EditorDesign } from "@/entities/qr";
import messages from "../../../messages/en.json";
import { heroDesign, isHeroLook } from "./hero-square";

/*
 * HEY-187: the homepage demo is a square (60 × 60 mm) QR + caption, not the 90 × 50 mm Business card, and it stays a
 * live, scannable code as the visitor edits it.
 */
describe("homepage square demo (HEY-187)", () => {
  const base = heroDesign(messages.home.tool.captionDefault);

  it("is a 60 × 60 mm square with the scan caption under the code", () => {
    const layout = designToLayout(base);
    expect([layout.preset, layout.unit, layout.width, layout.height, layout.qrSize]).toEqual(["caption", "mm", 60, 60, 44]);
    expect(layout.caption.text).toBe("Scan me");
    expect(layout.caption.weight).toBe(700);
  });

  it("starts as the graphite sticker code, readable and scannable as drawn (HEY-217)", async () => {
    const layout = designToLayout(base);
    expect(layout.colors).toMatchObject({ fg: "#24262B", eye: "#24262B", eyeIn: "#24262B", bg: "#FBF7F0", caption: "#24262B" });
    expect(isHeroLook(base)).toBe(true);
    expect(isHeroLook({ ...base, fg: "#1F5C45" })).toBe(false);
    // The sticker draws the code on its own (the caption goes in the shell's footer): that code scans too.
    const code = composeLayout(designToLayout({ ...base, preset: "qr" }), "https://www.heyqr.me/cafe-kit");
    expect(code.scan.ok).toBe(true);
    expect(await decodeSvg(code.svg)).toBe("https://www.heyqr.me/cafe-kit");
    const demo = "https://www.heyqr.me/cafe-kit";
    const c = composeLayout(layout, demo);
    expect(c.scan.ok).toBe(true);
    expect(await decodeSvg(c.svg)).toBe(demo);
  });

  it("scans as the visitor types, recolours and rewrites the caption", async () => {
    const edits: Partial<EditorDesign>[] = [
      { content: { type: "website", url: "https://anareyes.studio/portfolio" } },
      { content: { type: "website", url: "https://littlefern.cafe/menu?table=12" }, fg: "#1F5C45" },
      {
        content: { type: "wifi", ssid: "Fern Café guests", password: "kept-for-guests", security: "WPA", hidden: false },
        caption: "Join our Wi-Fi",
      },
    ];
    for (const edit of edits) {
      const d = { ...base, ...edit } as EditorDesign;
      const value = encodePayload(directContent(d.content));
      const c = composeLayout(designToLayout(d), value);
      expect(c.scan.ok, JSON.stringify(edit)).toBe(true);
      expect(await decodeSvg(c.svg), JSON.stringify(edit)).toBe(value);
    }
  });
});
