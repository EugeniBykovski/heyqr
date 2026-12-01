import { describe, expect, it } from "vitest";
import { decodeSvg } from "../src/node";
import { composeLayout, encodeQr, layoutSymbol, pickVersion, payloadBytes, versionCapacityBytes, type Layout } from "../src";

/*
 * HEY-208: a phone-test code is drawn at the printed code's QR version (minVersion), so both have the same modules per
 * side and the same module size at the same printed QR size. A short value at a higher version still decodes.
 */
const layout: Layout = {
  preset: "qr",
  unit: "mm",
  width: 40,
  height: 40,
  qrSize: 40,
  border: false,
  colors: { fg: "#0D0D12", eye: "#0D0D12", eyeIn: "#0D0D12", bg: "#FFFFFF", frame: "#0D0D12", caption: "#0D0D12" },
  style: { pattern: "square", eyeFrame: "square", eyeBall: "square" },
  caption: { text: "", fontFamily: "DM Sans", size: 12, weight: 700, align: "center", position: "after" },
};

describe("minVersion", () => {
  it("encodes a short value at the asked version, and never below what it needs", () => {
    expect(encodeQr("https://a.co", "M").version).toBe(1);
    expect(encodeQr("https://a.co", "M", 5).version).toBe(5);
    expect(encodeQr("https://a.co", "M", 5).size).toBe(37);
    const long = "https://example.com/" + "x".repeat(60);
    expect(encodeQr(long, "M", 2).version).toBe(pickVersion(payloadBytes(long), "M"));
  });

  it("capacity per version matches pickVersion's boundary", () => {
    for (const ecl of ["L", "M", "Q", "H"] as const)
      for (let v = 1; v <= 20; v++) {
        const cap = versionCapacityBytes(v, ecl);
        expect(pickVersion(cap, ecl)).toBeLessThanOrEqual(v);
        expect(pickVersion(cap + 1, ecl)).toBe(v + 1 > 20 ? 0 : v + 1);
      }
  });

  it("a test value drawn at the printed code's version has the same symbol and decodes", async () => {
    const printed = "https://www.heyqr.me/r/aB3dE5g";
    const test = "https://www.heyqr.me/r/t/Zx9";
    const p = layoutSymbol(layout, printed);
    const t = layoutSymbol(layout, test, p.version);
    expect(t.modules).toBe(p.modules);
    const out = composeLayout(layout, test, { minVersion: p.version });
    // Square modules: one rect per dark module, the symbol spans modules + 8 quiet-zone modules.
    expect(out.svg).toContain(`viewBox="0 0 ${p.modules + 8} ${p.modules + 8}"`);
    expect(await decodeSvg(out.svg, 600)).toBe(test);
  });
});
