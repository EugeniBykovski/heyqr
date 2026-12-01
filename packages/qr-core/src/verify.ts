/**
 * Node-only: decode a rendered code with ZXing (the reference decoder in tests and CI scan checks).
 */
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";
import { resvgOptions } from "./raster";

let zxingReady: Promise<unknown> | null = null;

function ensureZXing(): Promise<unknown> {
  if (!zxingReady) {
    // HEY-213: an app server (Next.js) ships the file under its working directory (next.config.ts traces it) and its
    // bundler rewrites require.resolve, so that path comes first; tests and scripts resolve it from the package.
    const shipped = path.join(process.cwd(), "node_modules", "zxing-wasm", "dist", "reader", "zxing_reader.wasm");
    const file = existsSync(shipped)
      ? shipped
      : path.join(path.dirname(createRequire(import.meta.url).resolve("zxing-wasm/reader")), "..", "..", "reader", "zxing_reader.wasm");
    const wasm = readFileSync(file);
    const wasmBinary = wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength);
    zxingReady = prepareZXingModule({ overrides: { wasmBinary }, fireImmediately: true });
  }
  return zxingReady;
}

/**
 * Decodes the exact SVG that will be exported, at a phone-like resolution.
 * Returns the decoded text or null. Call it after every edit (debounced) and show
 * "Scan verified" only when the text equals the encoded value.
 */
export async function decodeSvg(svg: string, width = 720): Promise<string | null> {
  await ensureZXing();
  const image = new Resvg(svg, resvgOptions({ width, background: "#ffffff" })).render();
  const data = new Uint8ClampedArray(image.pixels);
  const results = await readBarcodes(
    { data, width: image.width, height: image.height, colorSpace: "srgb" },
    { formats: ["QRCode"], tryHarder: true },
  );
  return results[0]?.text ?? null;
}

/** Decodes an encoded image file (e.g. the exported PNG) exactly as stored. Returns the decoded text or null. */
export async function decodeImage(file: Uint8Array, type = "image/png"): Promise<string | null> {
  await ensureZXing();
  const results = await readBarcodes(new Blob([file as Uint8Array<ArrayBuffer>], { type }), { formats: ["QRCode"], tryHarder: true });
  return results[0]?.text ?? null;
}

/** Decodes at several sizes (small sticker to poster); passes only if every size returns the expected value. */
export async function verifyScan(svg: string, expected: string, widths: number[] = [300, 600, 1200]): Promise<boolean> {
  for (const w of widths) {
    if ((await decodeSvg(svg, w)) !== expected) return false;
  }
  return true;
}
