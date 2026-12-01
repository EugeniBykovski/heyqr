import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { asciiEntryName, crc32, zipEntryNamer, zipFiles } from "./zip";

/* Design 4.3 "Download all": the archive opens with standard tools and holds the files unchanged. */
describe("zipFiles", () => {
  it("CRC-32 matches the standard check value", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("marks names as UTF-8 (general purpose flag bit 11), so non-Latin layout names survive", () => {
    const zip = zipFiles([{ name: "меню.png", data: new Uint8Array([1]) }]);
    expect(zip.readUInt16LE(6) & 0x0800).toBe(0x0800);
    expect(zip.subarray(30, 30 + Buffer.byteLength("меню.png")).toString("utf8")).toBe("меню.png");
  });

  it("unzip reads every file back byte for byte", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "heyqr-zip-"));
    const a = new TextEncoder().encode("<svg/>");
    const b = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]);
    writeFileSync(
      path.join(dir, "all.zip"),
      zipFiles([
        { name: "cafe-card.svg", data: a },
        { name: "poster.png", data: b },
      ]),
    );
    execFileSync("unzip", ["-q", "-o", path.join(dir, "all.zip"), "-d", path.join(dir, "out")]);
    expect(new Uint8Array(readFileSync(path.join(dir, "out", "cafe-card.svg")))).toEqual(a);
    expect(new Uint8Array(readFileSync(path.join(dir, "out", "poster.png")))).toEqual(b);
  });
});

describe("ZIP entry names (HEY-211 follow-up)", () => {
  it("are plain ASCII with the extension kept, accents dropped and size decimals intact", () => {
    expect(asciiEntryName("Little Fern Café Table tent", "png")).toBe("little-fern-cafe-table-tent.png");
    expect(asciiEntryName("Little Fern Café Window sticker editable 145.8x145.8mm", "svg")).toBe(
      "little-fern-cafe-window-sticker-editable-145.8x145.8mm.svg",
    );
    expect(asciiEntryName("menu. final .v2", "PDF")).toBe("menu-final-v2.pdf");
  });

  it("fall back when nothing Latin is left", () => {
    expect(asciiEntryName("Визитка", "png")).toBe("qr-code.png");
    expect(asciiEntryName("東京 · メニュー", "svg", "layout")).toBe("layout.svg");
  });

  it("never collide after normalization (case-insensitive)", () => {
    const name = zipEntryNamer();
    expect(["Café menu", "Cafe menu", "CAFE MENU", "Визитка", "Меню"].map((n) => name(n, "png"))).toEqual([
      "cafe-menu.png",
      "cafe-menu-2.png",
      "cafe-menu-3.png",
      "qr-code.png",
      "qr-code-2.png",
    ]);
  });
});
