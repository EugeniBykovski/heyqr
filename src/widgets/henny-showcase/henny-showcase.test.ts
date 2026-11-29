import { readFileSync } from "node:fs";
import path from "node:path";
import { decodeSvg } from "@heyqr/qr-core/verify";
import { describe, expect, it } from "vitest";
import { HENNY_QR_VALUE } from "./henny";

/*
 * The homepage shows "Scan verified" next to the Henny poster, so the code printed in the artwork must decode to
 * HeyQR at the sizes the page shows it: from the 1080 px original down to a 288 px phone column (the code is then
 * about 60 px wide). The poster is decoded as a whole, as a phone camera would see it.
 */
const png = readFileSync(path.join(import.meta.dirname, "henny-feed-4x5.png"));
const poster = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1350" width="1080" height="1350"><image width="1080" height="1350" href="data:image/png;base64,${png.toString("base64")}"/></svg>`;

describe("Henny poster", () => {
  it("is the 1080 × 1350 (4:5) artwork", () => {
    expect(png.readUInt32BE(16)).toBe(1080);
    expect(png.readUInt32BE(20)).toBe(1350);
  });

  it.each([1080, 640, 480, 360, 288])("its QR code decodes to HeyQR at %i px wide", async (width) => {
    expect(await decodeSvg(poster, width)).toBe(HENNY_QR_VALUE);
  });
});
