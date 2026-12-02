import "server-only";
import { decodeSvg } from "@heyqr/qr-core/verify";
import { contrastRatio, PNG_DEFAULTS, type Layout } from "@heyqr/qr-core";
import { getTranslations } from "next-intl/server";
import { KIT_PIECES, seasonDesigns, type KitCaptions, type KitPiece, type KitSeason } from "@/entities/cafe-kit";
import { designToLayout, DEFAULT_PRINT_SETTINGS, isHostedContent, type EditorDesign } from "@/entities/qr";
import { printSizes } from "@/entities/qr/model/print";
import { routing } from "@/i18n/routing";
import { canDownload, canDownloadPrintPack } from "../billing/entitlements";
import { db } from "../db";
import { printFileBody, specSheet } from "../print/files";
import { loadPrint } from "../print/load";
import { printSpecSheets } from "../print/print";
import { placementsOf } from "../placements/placements";
import { downloadFileName, encodedValue, renderExport } from "../qr/export";
import { logosFor } from "../qr/logos-for";
import { getQrCode, readable } from "../qr/repository";
import { zipEntryNamer, zipFiles } from "../qr/zip";
import { kitLayouts, kitOf } from "./kit";
import { applySeason, kitRevisions, sameDesigns, type KitRevision } from "./revisions";
import type { LoadedKit } from "./service";

/*
 * HEY-218 seasonal reprints as the pages, actions and routes use them. The rules are the existing ones: the code's
 * Print Pack covers every layout of it (so a reprint of an exported kit costs nothing), the kit's checkout plan decides
 * what a kit without one pays, files are rendered by the Print Pack and export renderers with their scan checks, and
 * every read is the owner's.
 */

type User = { id: string; email: string; name: string };
type Qr = NonNullable<LoadedKit["qr"]>;

const localeOf = (locale: string) => routing.locales.find((l) => l === locale) ?? routing.defaultLocale;

/** The season's printed words in the owner's language and in English (the caption font fallback). */
async function seasonWords(locale: string, season: KitSeason) {
  const [t, en] = await Promise.all([
    getTranslations({ locale: localeOf(locale), namespace: "cafeKit.seasonal.captions" }),
    getTranslations({ locale: routing.defaultLocale, namespace: "cafeKit.seasonal.captions" }),
  ]);
  const captions = (tr: typeof t): KitCaptions => ({
    tableTent: tr(`${season}.tableTent`, { venue: "{venue}" }),
    windowSticker: tr(`${season}.windowSticker`),
    counterCard: tr(`${season}.counterCard`, { venue: "{venue}" }),
  });
  return { captions: captions(t), fallback: captions(en) };
}

/** The season's three designs for this kit: its venue name, logo and code model. */
export async function seasonalDesignsFor(qr: Qr, season: KitSeason, locale: string): Promise<Record<KitPiece, EditorDesign>> {
  const words = await seasonWords(locale, season);
  const editor = qr.layouts[0]?.design.editor as EditorDesign | undefined;
  const venue = isHostedContent(qr.content) && qr.content.type === "menu" ? qr.content.name : qr.name;
  return seasonDesigns({ season, logo: editor?.logo ?? { kind: "none" }, venue, ...words, model: qr.model });
}

/** A link the reprint prints: the kit's own code, or a placement's code (HEY-210) with its own short link. */
export type ReprintLink = { qrCodeId: string; name: string | null; value: string };

/** The kit's code first, then its placements in order, each with the value its printed code holds. */
export async function reprintLinks(userId: string, qr: Qr): Promise<ReprintLink[]> {
  const placements = qr.model === "dynamic" ? await placementsOf(db, userId, qr.id) : [];
  const links: ReprintLink[] = [{ qrCodeId: qr.id, name: null, value: encodedValue(qr) }];
  for (const p of placements)
    if (p.shortCode)
      links.push({
        qrCodeId: p.qrCodeId,
        name: p.name,
        value: encodedValue({ model: "dynamic", content: qr.content, shortCode: p.shortCode }),
      });
  return links;
}

export type ScanCheck = { link: ReprintLink; ok: boolean; decoded: boolean; checkOk: boolean };

/**
 * The existing scan check for one rendered layout (the export renderer's report: contrast, quiet zone, logo) plus a
 * decode of the rendered SVG, which must read back exactly the link it prints.
 */
async function scanCheck(layout: Layout, link: ReprintLink): Promise<ScanCheck> {
  const out = await renderExport(layout, link.value, "svg", {});
  const decoded = (await decodeSvg(out.body.toString("utf8"))) === link.value;
  return { link, ok: out.scan.ok && decoded, decoded, checkOk: out.scan.ok };
}

export type SeasonPiece = {
  piece: KitPiece;
  name: string;
  before: Layout;
  after: Layout;
  finished: { width: number; height: number };
  sameSize: boolean;
  /** Module colour against the code's background (design: "Scan check passed · contrast 8.3:1"). */
  contrast: number;
  checks: ScanCheck[];
};

/** Design HEY-218 · 1 "before and after": each piece now and in the season, its size, and its checks per link. */
export async function previewSeason(
  userId: string,
  loaded: LoadedKit,
  season: KitSeason,
  locale: string,
  /** Once the season is applied, "before" is the revision it replaced (otherwise both sides would be the same). */
  replaced?: KitRevision | null,
) {
  const qr = loaded.qr;
  if (!qr) return null;
  const [designs, links, earlier] = await Promise.all([
    seasonalDesignsFor(qr, season, locale),
    reprintLinks(userId, qr),
    replaced
      ? readable(
          userId,
          replaced.pieces.map((p) => ({ id: p.layoutId, design: p.design })),
        )
      : null,
  ]);
  const pieces: SeasonPiece[] = [];
  for (const p of loaded.pieces) {
    const after = designToLayout(designs[p.piece]);
    const was = earlier?.find((l) => l.id === p.layoutId)?.design.layout;
    const finished = printSizes(after, DEFAULT_PRINT_SETTINGS).finished;
    pieces.push({
      piece: p.piece,
      name: p.name,
      before: was ?? p.layout,
      after,
      contrast: contrastRatio(after.colors.fg, after.colors.bg),
      finished,
      sameSize: Math.abs(finished.width - p.finished.width) < 0.05 && Math.abs(finished.height - p.finished.height) < 0.05,
      checks: await Promise.all(links.map((l) => scanCheck(after, l))),
    });
  }
  return { pieces, links, ok: pieces.length === KIT_PIECES.length && pieces.every((p) => p.sameSize && p.checks.every((c) => c.ok)) };
}

export type ApplySeasonOutcome =
  { ok: true; number: number; created: boolean } | { ok: false; error: "not_found" | "invalid" | "too_long" | "key_reused" | "scan_check" };

/** "Apply Winter 2026": the checks must pass for every piece and link, then the revision is saved (applySeason). */
export async function applySeasonFor(user: User, loaded: LoadedKit, season: KitSeason, requestKey: string, locale: string) {
  const qr = loaded.qr;
  if (!qr) return { ok: false, error: "not_found" } as const;
  const preview = await previewSeason(user.id, loaded, season, locale);
  if (!preview?.ok) return { ok: false, error: "scan_check" } as const;
  const designs = await seasonalDesignsFor(qr, season, locale);
  return applySeason(db, user.id, loaded.kit.id, { season, designs, requestKey }, (code) => encodedValue(code), logosFor(user.id));
}

export type HistoryEntry = { number: number; label: KitRevision["label"]; createdAt: Date; until: Date | null; current: boolean };

/**
 * Design HEY-218 · 2 "Layout history": every saved revision, newest first, each with its own files. The current one is
 * the revision whose designs the kit's layouts hold now; after an edit in the editor none is (the current files are
 * the done page's).
 */
export async function kitHistory(userId: string, kitId: string, qr: Qr) {
  // Stored records on both sides (logo references, not the signed addresses a page shows).
  const [rows, live] = await Promise.all([kitRevisions(db, userId, kitId), kitLayouts(db, qr.id)]);
  const entries: HistoryEntry[] = rows.map((r, i) => ({
    number: r.number,
    label: r.label,
    createdAt: r.createdAt,
    until: rows[i - 1]?.createdAt ?? null,
    current: sameDesigns(r.pieces, live),
  }));
  return entries;
}

/**
 * The files of one revision (design HEY-218 · 2 "Files"): for the kit's code, each piece's print PDF and editable SVG
 * (Print Pack renderer) and PNG at 300 dpi, plus the print specifications; for each placement, each piece's PNG and SVG
 * with the placement's own link (the HEY-210 placement files). Everything is drawn from the revision's own designs.
 * Errors are the routes' answers: nothing is returned as a file unless every scan check passed.
 */
export async function revisionZip(
  userId: string,
  kitId: string,
  revision: KitRevision,
  locale: string | undefined,
): Promise<{ ok: true; name: string; body: Uint8Array<ArrayBuffer> } | { ok: false; status: 402 | 404 | 422 }> {
  const kit = await kitOf(db, userId, kitId);
  const qr = kit?.qrCodeId ? await getQrCode(userId, kit.qrCodeId) : undefined;
  if (!kit || !qr) return { ok: false, status: 404 };
  if (!(await canDownloadPrintPack(userId, qr))) return { ok: false, status: 402 };
  const designs = await readable(
    userId,
    revision.pieces.map((p) => ({ id: p.layoutId, design: p.design })),
  );
  const files: { name: string; data: Uint8Array }[] = [];
  const entryName = zipEntryNamer();
  const sheets: Awaited<ReturnType<typeof specSheet>>[] = [];
  const pages: Parameters<typeof printSpecSheets>[0] = [];
  for (const [i, p] of revision.pieces.entries()) {
    const layout = designs[i]?.design.layout;
    const own = qr.layouts.find((l) => l.id === p.layoutId) ?? qr.layouts[i];
    if (!layout || !own) return { ok: false, status: 404 };
    const loaded = await loadPrint(userId, own.id, {}, { layout, revision: revision.id });
    if (!loaded.ok || !loaded.ctx.unlocked) return { ok: false, status: loaded.ok ? 402 : 404 };
    if (!loaded.ctx.page.scanOk) return { ok: false, status: 422 };
    const input = { ...loaded.ctx, locale };
    for (const kind of ["pdf", "svg"] as const) {
      const f = await printFileBody(kind, input);
      files.push({ name: entryName(f.base, f.ext), data: new Uint8Array(f.body) });
    }
    const png = await renderExport(layout, loaded.ctx.value, "png", { dpi: 300 });
    if (!png.scan.ok) return { ok: false, status: 422 };
    files.push({ name: entryName(`${qr.name} ${p.name} 300dpi`, "png"), data: new Uint8Array(png.body) });
    const sheet = await specSheet(input);
    sheets.push(sheet);
    pages.push({ page: loaded.ctx.page, meta: sheet.meta });
  }
  const labels = sheets[0]?.labels;
  if (!labels) return { ok: false, status: 404 };
  files.push({ name: entryName(`${qr.name} print specifications`, "pdf"), data: new Uint8Array(await printSpecSheets(pages, labels)) });

  for (const link of (await reprintLinks(userId, qr)).slice(1)) {
    const code = await getQrCode(userId, link.qrCodeId);
    if (!code || !(await canDownload(userId, code))) continue;
    for (const [i, p] of revision.pieces.entries()) {
      const layout = designs[i]?.design.layout;
      if (!layout) continue;
      for (const format of ["png", "svg"] as const) {
        const out = await renderExport(
          layout,
          link.value,
          format,
          layout.unit === "mm" ? { dpi: PNG_DEFAULTS.dpi } : { scale: PNG_DEFAULTS.scale },
        );
        if (!out.scan.ok) return { ok: false, status: 422 };
        files.push({ name: entryName(`${link.name ?? "placement"} ${p.name}`, format), data: new Uint8Array(out.body) });
      }
    }
  }
  return {
    ok: true,
    name: downloadFileName(`${qr.name} Cafe Kit rev ${revision.number}`, "zip").header,
    body: new Uint8Array(zipFiles(files)),
  };
}

export type { KitRevision };
