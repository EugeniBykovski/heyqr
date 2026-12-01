import { createHash } from "node:crypto";
import { brandHeader, composeLayout, layoutGeometry, type Layout } from "@heyqr/qr-core";
import { rasterizeSvg, rasterizeSvgPixels } from "@heyqr/qr-core/raster";
import PDFDocument from "pdfkit";
import SVGtoPDF, { type SvgColor } from "svg-to-pdfkit";
import {
  effectivePpi,
  MIN_LOGO_PPI,
  MIN_PRINT_QR_MM,
  pixelsNeeded,
  printColors,
  printSizes,
  srgbOf,
  type PrintSettings,
} from "../../entities/qr/model/print";
import { captionFontFaces } from "../qr/export";
import type { CmykConverter } from "./cmyk";

/*
 * Design 8.x / Handoff · Commerce §4 "Print Preview contract": the preview and the print files come from one function,
 * keyed by the saved layout revision and the print settings (renderKey). The page is the layout at its finished size,
 * the background carried into the bleed, and crop marks; the PDF is that page as vector with the caption fonts
 * embedded. An sRGB file keeps the layout's colours untagged; a CMYK profile (HEY-188) converts every colour and image
 * with its ICC profile (cmyk.ts) and embeds that profile as the PDF's output intent.
 * Plain module (no "server-only") so tests render the same files as the routes.
 */
const MM_TO_PT = 72 / 25.4;
const f = (v: number) => Number(v.toFixed(3)).toString();

/**
 * HEY-196: the editable SVG with each part of the layout in its own named group (layers in Illustrator, Inkscape and
 * Figma): the card or background, the QR code, the logo and each text. Only groups are added; every element keeps its
 * geometry and colours, so the file draws exactly as before.
 */
export function groupedPrintSvg(svg: string): string {
  const open = /^<svg\b[^>]*>/.exec(svg);
  const close = svg.lastIndexOf("</svg>");
  if (!open || close < 0) return svg;
  const body = svg.slice(open[0].length, close);
  const parts: string[] = [];
  const re = /<(\/?)([a-zA-Z][\w:-]*)\b[^>]*?(\/?)>/g;
  let depth = 0;
  let start = 0;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    const [tag, closing, , selfClosing] = m;
    if (depth === 0 && !closing) start = m.index;
    if (closing) depth -= 1;
    else if (!selfClosing) depth += 1;
    if (depth === 0) {
      parts.push(body.slice(last, start), body.slice(start, m.index + tag.length));
      last = m.index + tag.length;
    }
  }
  parts.push(body.slice(last));
  const count = new Map<string, number>();
  const named = parts.map((part, i) => {
    if (i % 2 === 0) return part; // whitespace between elements
    const name = /^<([a-zA-Z][\w:-]*)/.exec(part)?.[1] ?? "";
    const role =
      name === "defs" || name === "style"
        ? null
        : name === "svg"
          ? "qr-code"
          : name === "image"
            ? "logo"
            : name === "text"
              ? "text"
              : name === "rect"
                ? / stroke="/.test(part)
                  ? "card"
                  : "background"
                : "art";
    if (!role) return part;
    const n = (count.get(role) ?? 0) + 1;
    count.set(role, n);
    const id = role === "text" || role === "art" || n > 1 ? `heyqr-${role}-${n}` : `heyqr-${role}`;
    return `<g id="${id}">${part}</g>`;
  });
  return `${open[0]}${named.join("")}</svg>`;
}

/** Width and height of a PNG, JPEG or WebP data URL from its header, or null (SVG and unknown formats). */
export function rasterSize(href: string | undefined): { width: number; height: number } | null {
  const m = href?.match(/^data:(image\/[a-z+]+);base64,(.*)$/);
  if (!m?.[2]) return null;
  const b = Buffer.from(m[2], "base64");
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1] ?? 0;
      const len = b.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
        return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
      i += 2 + len;
    }
    return null;
  }
  if (b.length > 30 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") {
    const kind = b.toString("ascii", 12, 16);
    if (kind === "VP8X") return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    if (kind === "VP8 ") return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    if (kind === "VP8L") {
      const bits = b.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
  }
  return null;
}

export type PrintWarning = { code: "logo_low_ppi"; ppi: number; needPx: number } | { code: "qr_small"; qrMm: number };

export interface PrintPage {
  svg: string;
  sizes: ReturnType<typeof printSizes>;
  /** HEY-188: `cmyk` ("C M Y K" percentages) only when a CMYK profile is selected. */
  colors: { role: string; roles: string[]; hex: string; srgb: string; cmyk?: string }[];
  logo: { raster: boolean; px: number | null; ppi: number | null; mm: number } | null;
  warnings: PrintWarning[];
  renderKey: string;
  scanOk: boolean;
}

export const renderKeyOf = (layoutId: string, revision: string, s: PrintSettings) =>
  createHash("sha256")
    .update(`${layoutId}|${revision}|${JSON.stringify([s.scale, s.bleed, s.cropMarks, s.profile])}`)
    .digest("hex")
    .slice(0, 20);

/** The print page of a layout, its sizes, colours, logo resolution and warnings. `layout` has its images embedded. */
/** `compose.minVersion` (HEY-208): the phone test's proof draws its test link at the printed code's QR version. */
export function printPage(
  layout: Layout,
  value: string,
  s: PrintSettings,
  key: { layoutId: string; revision: string },
  compose: { minVersion?: number } = {},
): PrintPage {
  const sizes = printSizes(layout, s);
  const g = layoutGeometry(layout);
  const composed = composeLayout(layout, value, { minVersion: compose.minVersion });
  // The layout as a nested SVG at the finished size; its own viewBox keeps every part in proportion.
  const nested = composed.svg.replace(
    /^<svg [^>]*?viewBox="([^"]+)"[^>]*>/,
    (_m, vb: string) =>
      `<svg x="${f(sizes.trim.x)}" y="${f(sizes.trim.y)}" width="${f(sizes.finished.width)}" height="${f(sizes.finished.height)}" viewBox="${vb}">`,
  );
  const { width: W, height: H } = sizes.page;
  const { x: tx, y: ty } = sizes.trim;
  const fw = sizes.finished.width;
  const fh = sizes.finished.height;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${f(W)}mm" height="${f(H)}mm" viewBox="0 0 ${f(W)} ${f(H)}">`;
  if (s.bleed > 0)
    svg += `<rect x="${f(tx - s.bleed)}" y="${f(ty - s.bleed)}" width="${f(fw + 2 * s.bleed)}" height="${f(fh + 2 * s.bleed)}" fill="${layout.colors.bg}"/>`;
  svg += nested;
  if (s.cropMarks) {
    const len = 5;
    const gap = s.bleed + 1;
    const d: string[] = [];
    for (const x of [tx, tx + fw])
      d.push(`M${f(x)} ${f(ty - gap)}V${f(ty - gap - len)}`, `M${f(x)} ${f(ty + fh + gap)}V${f(ty + fh + gap + len)}`);
    for (const y of [ty, ty + fh])
      d.push(`M${f(tx - gap)} ${f(y)}H${f(tx - gap - len)}`, `M${f(tx + fw + gap)} ${f(y)}H${f(tx + fw + gap + len)}`);
    // 0.25 pt registration lines.
    svg += `<path d="${d.join("")}" fill="none" stroke="#000000" stroke-width="0.0882"/>`;
  }
  svg += "</svg>";

  // Logo resolution at the finished size: the logo box is a share of the symbol's modules; vector logos never warn.
  const logo = layout.style.logo;
  const href = logo?.href ?? layout.topLogoHref;
  const warnings: PrintWarning[] = [];
  let logoInfo: PrintPage["logo"] = null;
  if (href) {
    const total = Number(composed.svg.match(/<svg x="[^"]*" y="[^"]*" width="[^"]*" height="[^"]*" viewBox="0 0 (\d+)/)?.[1] ?? 0);
    const header = logo?.href ? null : brandHeader(layout, g);
    // The brand card logo's longest side as drawn (its bounded box keeps the image's aspect ratio).
    const mm =
      logo?.href && total > 8
        ? ((logo.size * (total - 8)) / total) * g.qr[2] * s.scale
        : (header ? Math.max(header.logo[2], header.logo[3]) : g.qr[2] * 0.3) * s.scale;
    const px = rasterSize(href);
    const longest = px ? Math.max(px.width, px.height) : null;
    const ppi = longest ? effectivePpi(longest, mm) : null;
    logoInfo = { raster: px !== null, px: longest, ppi, mm: Math.round(mm * 10) / 10 };
    if (ppi !== null && ppi < MIN_LOGO_PPI) warnings.push({ code: "logo_low_ppi", ppi, needPx: pixelsNeeded(mm) });
  }
  // An icon from the library is vector: it is reported as a logo that is sharp at any size (design: "Vector").
  if (!href && logo?.iconPath) {
    const total = Number(composed.svg.match(/<svg x="[^"]*" y="[^"]*" width="[^"]*" height="[^"]*" viewBox="0 0 (\d+)/)?.[1] ?? 0);
    const mm = total > 8 ? ((logo.size * (total - 8)) / total) * g.qr[2] * s.scale : g.qr[2] * logo.size * s.scale;
    logoInfo = { raster: false, px: null, ppi: null, mm: Math.round(mm * 10) / 10 };
  }
  if (sizes.qr < MIN_PRINT_QR_MM) warnings.push({ code: "qr_small", qrMm: sizes.qr });
  return {
    svg,
    sizes,
    colors: printColors(layout).map((c) => ({ ...c, srgb: srgbOf(c.hex) })),
    logo: logoInfo,
    warnings,
    renderKey: renderKeyOf(key.layoutId, key.revision, s),
    scanOk: composed.scan.ok,
  };
}

/** A PNG of an SVG or WebP data URL, `px` wide, for PDFKit (it embeds PNG and JPEG only). */
function pngOf(href: string, w: number, h: number): string {
  const wrapper = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><image href="${href}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet"/></svg>`;
  return `data:image/png;base64,${rasterizeSvg(wrapper, { width: w }).toString("base64")}`;
}

/**
 * HEY-196: an uploaded SVG logo the PDF can draw as vector, or null. Only a self-contained drawing qualifies: no images,
 * scripts, foreign objects, entities, or references outside the file (svg-to-pdfkit would read file paths on the server),
 * so anything else keeps the raster fallback.
 */
export function inlineSvgLogo(text: string): { viewBox: string; attrs: string; inner: string } | null {
  const src = text.replace(/<\?xml[^>]*\?>/, "").trim();
  if (/<!(?:ENTITY|DOCTYPE)|<(?:image|foreignObject|script|iframe|audio|video|object|embed)\b/i.test(src)) return null;
  if (/(?:xlink:)?href\s*=\s*["'](?!#)/i.test(src) || /url\(\s*(?!["']?#)/i.test(src) || /@import/i.test(src)) return null;
  const root = /^<svg\b([^>]*)>([\s\S]*)<\/svg>$/i.exec(src);
  if (!root) return null;
  const rootAttrs = root[1] ?? "";
  const num = (name: string) => Number(new RegExp(`\\s${name}\\s*=\\s*["']\\s*([\\d.]+)`, "i").exec(rootAttrs)?.[1] ?? NaN);
  const vb = /\sviewBox\s*=\s*["']([^"']+)["']/i.exec(rootAttrs)?.[1];
  const w = num("width");
  const h = num("height");
  const viewBox = vb ?? (w > 0 && h > 0 ? `0 0 ${w} ${h}` : null);
  if (!viewBox) return null;
  // Presentation attributes of the root (fill, stroke, style…) still apply to its children, on a group.
  const attrs = rootAttrs
    .replace(/\s(?:xmlns(?::\w+)?|width|height|x|y|viewBox|preserveAspectRatio|version|id)\s*=\s*("[^"]*"|'[^']*')/gi, "")
    .trim();
  return { viewBox, attrs, inner: root[2] ?? "" };
}

const attrOf = (attrs: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(` ${attrs}`)?.[1];

/**
 * Images ready for the PDF (HEY-196): an SVG logo stays vector when it is self-contained; a WebP becomes a PNG at its
 * own pixel size (never upsampled, so its detail and the low-resolution warning stay as they are); PNG and JPEG are
 * embedded as they are. Other SVGs fall back to a 2400 px PNG (200 mm at 300 ppi).
 */
export function pdfReadyImages(svg: string, options: { cmyk?: boolean } = {}): string {
  return svg.replace(/<image\b([^>]*?)\/>/g, (whole, attrs: string) => {
    const href = attrOf(attrs, "href");
    if (!href) return whole;
    const svgData = /^data:image\/svg\+xml;base64,(.+)$/.exec(href)?.[1];
    if (svgData) {
      const logo = inlineSvgLogo(Buffer.from(svgData, "base64").toString("utf8"));
      // HEY-188: svg-to-pdfkit computes a mask from RGB values, so in a CMYK file a masked drawing becomes a CMYK image.
      if (logo && !(options.cmyk && /<mask\b/i.test(logo.inner))) {
        const box = ["x", "y", "width", "height"].map((k) => `${k}="${attrOf(attrs, k) ?? "0"}"`).join(" ");
        const fit = attrOf(attrs, "preserveAspectRatio") ?? "xMidYMid meet";
        // The image's own opacity, clip and transform (the branded artwork is drawn at 13 %) carry over to the drawing.
        const carried = ["opacity", "clip-path", "transform"]
          .map((k) => [k, attrOf(attrs, k)] as const)
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => `${k}="${v}"`)
          .join(" ");
        const nested = `<svg ${box} viewBox="${logo.viewBox}" preserveAspectRatio="${fit}"><g ${logo.attrs}>${logo.inner}</g></svg>`;
        return carried ? `<g ${carried}>${nested}</g>` : nested;
      }
      return whole.replace(href, pngOf(href, 2400, 2400));
    }
    if (href.startsWith("data:image/webp;")) {
      const px = rasterSize(href);
      return whole.replace(href, px ? pngOf(href, px.width, px.height) : pngOf(href, 2400, 2400));
    }
    return whole;
  });
}

async function pdfBuffer(size: [number, number], build: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  const doc = new PDFDocument({ size, margin: 0, pdfVersion: "1.7", info: { Producer: "HeyQR", Creator: "HeyQR" } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  build(doc);
  doc.end();
  return done;
}

/**
 * HEY-69: the page boxes print-shop software reads. TrimBox is the finished size (where the crop marks point), BleedBox
 * the trim plus bleed; both centred on the page (room for the marks around them). PDF points, origin bottom left.
 */
export function printBoxes(sizes: PrintPage["sizes"], bleed: number): { trim: number[]; bleed: number[] } {
  const box = (inset: number) =>
    [inset, inset, sizes.page.width - inset, sizes.page.height - inset].map((mm) => Math.round(mm * MM_TO_PT * 1000) / 1000);
  return { trim: box(sizes.trim.x), bleed: box(sizes.trim.x - bleed) };
}

/** PDFKit's image interface (what doc.image() and its registry use), for an image the export builds itself. */
interface PdfImage {
  width: number;
  height: number;
  label: string;
  obj?: PDFKit.PDFKitReference;
  embed(doc: PDFKit.PDFDocument): void;
}

/**
 * HEY-188: every image of a CMYK page becomes a DeviceCMYK image at its own pixel size (never resampled, so the
 * low-resolution warning still describes it). Transparency stays a soft mask (PDF/X-4 allows it) rather than being
 * flattened onto a guessed background. The images are registered under their data URL, so svg-to-pdfkit draws these
 * instead of opening the PNG or JPEG as RGB. An image that can't be read stops the file: it is never left in RGB.
 */
function registerCmykImages(doc: PDFKit.PDFDocument, svg: string, cmyk: CmykConverter) {
  const registry = (doc as unknown as { _imageRegistry: Record<string, PdfImage> })._imageRegistry;
  let n = 0;
  for (const m of svg.matchAll(/<image\b([^>]*?)\/>/g)) {
    const href = attrOf(m[1] ?? "", "href");
    if (!href || registry[href]) continue;
    const size = /^data:image\/(?:png|jpeg);base64,/.test(href) ? rasterSize(href) : null;
    if (!size) throw new Error("An image of the print page can't be converted to CMYK.");
    const { width, height } = size;
    const { rgba } = rasterizeSvgPixels(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><image href="${href}" width="${width}" height="${height}" preserveAspectRatio="none"/></svg>`,
      { width, systemFonts: false },
    );
    const count = width * height;
    const rgb = new Uint8Array(count * 3);
    const alpha = new Uint8Array(count);
    let opaque = true;
    for (let i = 0; i < count; i++) {
      rgb[i * 3] = rgba[i * 4] ?? 255;
      rgb[i * 3 + 1] = rgba[i * 4 + 1] ?? 255;
      rgb[i * 3 + 2] = rgba[i * 4 + 2] ?? 255;
      alpha[i] = rgba[i * 4 + 3] ?? 255;
      if (alpha[i] !== 255) opaque = false;
    }
    const pixels = cmyk.pixels(rgb, count);
    const image: PdfImage = {
      width,
      height,
      label: `IC${++n}`,
      embed(d) {
        const base = { Type: "XObject", Subtype: "Image", Width: width, Height: height, BitsPerComponent: 8 };
        let smask: PDFKit.PDFKitReference | undefined;
        if (!opaque) {
          smask = d.ref({ ...base, ColorSpace: "DeviceGray" });
          smask.end(Buffer.from(alpha));
        }
        const obj = d.ref({ ...base, ColorSpace: "DeviceCMYK", ...(smask ? { SMask: smask } : {}) });
        obj.end(Buffer.from(pixels));
        image.obj = obj;
      },
    };
    registry[href] = image;
  }
}

/** A PDF text string (PDFKit writes a String object as a literal string and a plain string as a name). */
const pdfString = (s: string) => new String(s);

/** HEY-188: the selected ICC profile as the document's PDF/X output intent (written by every PDF/X-4 workflow). */
function addOutputIntent(doc: PDFKit.PDFDocument, cmyk: CmykConverter) {
  const profile = doc.ref({ N: 4 });
  profile.end(cmyk.icc);
  const intent = doc.ref({
    Type: "OutputIntent",
    S: "GTS_PDFX",
    OutputConditionIdentifier: pdfString(cmyk.outputIntent.identifier),
    OutputCondition: pdfString(cmyk.outputIntent.condition),
    RegistryName: pdfString("http://www.color.org"),
    Info: pdfString(cmyk.outputIntent.info),
    DestOutputProfile: profile,
  });
  intent.end(undefined);
  (doc as unknown as { _root: { data: Record<string, unknown> } })._root.data.OutputIntents = [intent];
}

/**
 * The print PDF: the page as vector, caption fonts embedded, with TrimBox and BleedBox. sRGB (untagged DeviceRGB), or
 * with `cmyk` (HEY-188) every colour of paths, text and gradients in DeviceCMYK, images as DeviceCMYK, and the profile
 * embedded as the output intent. The sRGB file is unchanged by the CMYK path (srgb-golden.test.ts).
 */
export async function printPdf(layout: Layout, page: PrintPage, bleed: number, cmyk?: CmykConverter): Promise<Buffer> {
  const faces = captionFontFaces(layout);
  const W = page.sizes.page.width * MM_TO_PT;
  const H = page.sizes.page.height * MM_TO_PT;
  const boxes = printBoxes(page.sizes, bleed);
  const fontCallback = (family: string, bold: boolean) => {
    const face =
      faces.find((x) => family.includes(x.family) && (bold ? x.weight >= 600 : x.weight < 600)) ??
      faces.find((x) => family.includes(x.family)) ??
      faces[0];
    return face?.file ?? "Helvetica";
  };
  return pdfBuffer([W, H], (doc) => {
    const pageDict = doc.page.dictionary.data as Record<string, unknown>;
    pageDict.TrimBox = boxes.trim;
    pageDict.BleedBox = boxes.bleed;
    if (!cmyk) {
      SVGtoPDF(doc, pdfReadyImages(page.svg), 0, 0, { width: W, height: H, fontCallback });
      return;
    }
    const svg = pdfReadyImages(page.svg, { cmyk: true });
    registerCmykImages(doc, svg, cmyk);
    const colorCallback = (c: SvgColor | undefined): SvgColor | undefined =>
      c && Array.isArray(c[0]) && c[0].length === 3 ? [cmyk.color(c[0]), c[1]] : c;
    SVGtoPDF(doc, svg, 0, 0, { width: W, height: H, fontCallback, colorCallback });
    addOutputIntent(doc, cmyk);
  });
}

export type SpecLabels = Record<
  "title" | "finished" | "page" | "bleed" | "marks" | "qr" | "profile" | "srgb" | "logo" | "vector" | "colors" | "key" | "yes" | "no",
  string
> &
  Record<string, string>;

export type SpecMeta = {
  name: string;
  layoutName: string;
  settings: PrintSettings;
  fontFile: string;
  boldFile: string;
  /** HEY-196: the saved layout revision the files were made from (the same one as the render key). */
  revision?: string;
  /** HEY-196: the print page's warnings, already worded (low-resolution logo, small code). */
  warnings?: string[];
};

/** The specifications sheet (design "Color and size sheet"): A4, the sizes and colour values of this print. */
export async function printSpecPdf(page: PrintPage, meta: SpecMeta, labels: SpecLabels): Promise<Buffer> {
  return printSpecSheets([{ page, meta }], labels);
}

/**
 * HEY-211: several prints' sheets in one PDF, one A4 page each (the Café Kit's one specifications file for its three
 * pieces). Each page is exactly the single sheet of that print.
 */
export async function printSpecSheets(sheets: { page: PrintPage; meta: SpecMeta }[], labels: SpecLabels): Promise<Buffer> {
  const first = sheets[0];
  if (!first) throw new Error("No specifications to draw");
  return pdfBuffer([595.28, 841.89], (doc) => {
    doc.registerFont("body", first.meta.fontFile);
    doc.registerFont("bold", first.meta.boldFile);
    for (const [i, s] of sheets.entries()) {
      if (i > 0) doc.addPage({ size: [595.28, 841.89], margin: 0 });
      drawSpec(doc, s.page, s.meta, labels);
    }
  });
}

function drawSpec(doc: PDFKit.PDFDocument, page: PrintPage, meta: SpecMeta, labels: SpecLabels) {
  const x = 56;
  let y = 64;
  const row = (k: string, v: string) => {
    doc.font("body").fontSize(10).fillColor("#5F5F68").text(k, x, y, { width: 170 });
    doc
      .font("bold")
      .fontSize(10)
      .fillColor("#0D0D12")
      .text(v, x + 180, y, { width: 300 });
    y += 22;
  };
  doc.font("bold").fontSize(20).fillColor("#0D0D12").text(labels.title, x, y);
  y += 30;
  doc.font("body").fontSize(11).fillColor("#5F5F68").text(`${meta.name} · ${meta.layoutName}`, x, y);
  y += 34;
  const s = page.sizes;
  row(labels.finished, `${s.finished.width} × ${s.finished.height} mm`);
  row(labels.page, `${s.page.width} × ${s.page.height} mm`);
  row(labels.bleed, `${meta.settings.bleed} mm`);
  row(labels.marks, meta.settings.cropMarks ? labels.yes : labels.no);
  if (labels.safe) row(labels.safe, `${Math.round(s.safe * 10) / 10} mm`);
  row(labels.qr, `${s.qr} mm`);
  row(labels.profile, labels.srgb);
  if (labels.standard && labels.standardValue) row(labels.standard, labels.standardValue);
  if (page.logo) row(labels.logo, page.logo.ppi ? `${page.logo.ppi} ppi · ${page.logo.mm} mm` : labels.vector);
  if (labels.warnings) {
    const list = meta.warnings ?? [];
    if (list.length === 0) row(labels.warnings, labels.none ?? "—");
    for (const [i, w] of list.entries()) row(i === 0 ? labels.warnings : "", w);
  }
  if (labels.revision && meta.revision) row(labels.revision, meta.revision);
  y += 12;
  doc.font("bold").fontSize(12).fillColor("#0D0D12").text(labels.colors, x, y);
  y += 22;
  for (const c of page.colors) {
    doc.rect(x, y - 2, 16, 16).fillAndStroke(c.hex, "#C9C9D1");
    doc
      .font("body")
      .fontSize(10)
      .fillColor("#0D0D12")
      .text(
        `${c.roles.map((r) => labels[`role_${r}`] ?? r).join(", ")}   ${c.hex}   sRGB ${c.srgb}${c.cmyk ? `   CMYK ${c.cmyk}` : ""}`,
        x + 26,
        y,
        {
          width: 460,
        },
      );
    y += 24;
  }
  y += 16;
  doc.font("body").fontSize(9).fillColor("#5F5F68").text(`${labels.key} ${page.renderKey}`, x, y);
}

/**
 * Design 3.x "PDF · Vector for print shops": the layout itself as a one-page vector PDF at its own size (mm layouts in
 * mm, screen layouts at 96 px per inch), caption fonts embedded, sRGB. No bleed or crop marks (that's the Print Pack).
 */
export async function layoutPdf(
  layout: Layout,
  value: string,
  options: { transparent?: boolean } = {},
): Promise<{ body: Buffer; scanOk: boolean }> {
  const composed = composeLayout(layout, value, { transparent: options.transparent });
  const g = layoutGeometry(layout);
  const toPt = layout.unit === "mm" ? MM_TO_PT : 0.75;
  const W = g.width * toPt;
  const H = g.height * toPt;
  const faces = captionFontFaces(layout);
  const body = await pdfBuffer([W, H], (doc) => {
    SVGtoPDF(doc, pdfReadyImages(composed.svg), 0, 0, {
      width: W,
      height: H,
      fontCallback: (family, bold) => {
        const face =
          faces.find((x) => family.includes(x.family) && (bold ? x.weight >= 600 : x.weight < 600)) ??
          faces.find((x) => family.includes(x.family)) ??
          faces[0];
        return face?.file ?? "Helvetica";
      },
    });
  });
  return { body, scanOk: composed.scan.ok };
}
