import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { EditorDesign } from "../../entities/qr/model/design";
import { designToLayout } from "../../entities/qr/model/design";
import { designSettingsOf } from "../../entities/qr/model/design-schema";
import type { HostedContent } from "../../entities/qr/model/hosted";
import { KIT_PIECES, type KitPiece } from "../../entities/cafe-kit/model/pieces";
import { laterStep, type KitPath, type KitStep } from "../../entities/cafe-kit/model/steps";
import * as schema from "../db/schema";
import { parseDestination } from "../qr/destination";
import { saveQrWithLayouts, type PrepareContent } from "../qr/save-qr";
import { updateLayoutDesign, type PrepareRecord } from "../qr/update-layout";

/*
 * HEY-211 Café Kit records. A kit is one QR code with the three piece layouts (sort order 0–2) plus its cafe_kit row.
 * Every write is the owner's only and safe to repeat: a start request carries a key (the same key returns the same kit),
 * the menu is saved under the kit's claim key (one code per kit), and a step only ever moves forward.
 * Plain module (no "server-only") so the PostgreSQL tests exercise the same functions as the actions.
 */

type Db = NodePgDatabase<typeof schema>;
export type KitRow = typeof schema.cafeKit.$inferSelect;
export type PieceDesigns = Record<KitPiece, EditorDesign>;

/** The piece layouts as saveQrWithLayouts writes them, in kit order. */
const layoutsOf = (designs: PieceDesigns, names: Record<KitPiece, string>) =>
  KIT_PIECES.map((p) => ({ name: names[p], layout: designToLayout(designs[p]), editor: designSettingsOf(designs[p]) }));

/** The owner's kit, or null (another account's kit is never found). */
export async function kitOf(db: Db, userId: string, kitId: string): Promise<KitRow | null> {
  return (await db.query.cafeKit.findFirst({ where: and(eq(schema.cafeKit.id, kitId), eq(schema.cafeKit.userId, userId)) })) ?? null;
}

/** The owner's most recent unfinished kit whose code still exists, to resume from the landing page. */
export async function openKit(db: Db, userId: string): Promise<KitRow | null> {
  const rows = await db
    .select({ kit: schema.cafeKit })
    .from(schema.cafeKit)
    .leftJoin(schema.qrCode, eq(schema.qrCode.id, schema.cafeKit.qrCodeId))
    .where(and(eq(schema.cafeKit.userId, userId), sql`${schema.cafeKit.step} <> 'done'`, isNull(schema.qrCode.deletedAt)))
    .orderBy(desc(schema.cafeKit.updatedAt))
    .limit(1);
  return rows[0]?.kit ?? null;
}

/** HEY-217: whether the owner has any Café Kit at all (the empty state shows only without one). */
export async function hasKit(db: Db, userId: string): Promise<boolean> {
  const [row] = await db.select({ id: schema.cafeKit.id }).from(schema.cafeKit).where(eq(schema.cafeKit.userId, userId)).limit(1);
  return Boolean(row);
}

/** The kit's code layouts in piece order (the first three by sort order). */
export async function kitLayouts(db: Db, qrCodeId: string) {
  return db.query.qrLayout.findMany({ where: eq(schema.qrLayout.qrCodeId, qrCodeId), orderBy: [asc(schema.qrLayout.sortOrder)], limit: 3 });
}

/** Moves the kit's furthest step forward (never back). */
export async function reachStep(db: Db, userId: string, kitId: string, step: KitStep) {
  const kit = await kitOf(db, userId, kitId);
  if (!kit) return null;
  const next = laterStep(kit.path, kit.step, step);
  if (next !== kit.step)
    await db
      .update(schema.cafeKit)
      .set({ step: next, updatedAt: sql`now()` })
      .where(and(eq(schema.cafeKit.id, kitId), eq(schema.cafeKit.userId, userId)));
  return { ...kit, step: next };
}

type Ids = { newId: () => string };

export type StartLinkResult =
  { ok: true; kitId: string; qrCodeId: string; created: boolean } | { ok: false; error: "invalid_url" | "draft_limit" | "invalid" };

/**
 * "I already have a menu link" → Continue: a Dynamic website code for the URL with the three pieces, and the kit. The
 * same start key returns the kit it made (a double click, a retry after a lost response, a reload of the result).
 */
export async function startLinkKit(
  db: Db,
  userId: string,
  input: { url: string; venue: string; startKey: string; designs: PieceDesigns; names: Record<KitPiece, string> },
  ids: Ids,
  prepare?: PrepareRecord,
): Promise<StartLinkResult> {
  const parsed = parseDestination(input.url);
  if (!parsed.ok) return { ok: false, error: "invalid_url" };
  return db.transaction(async (tx) => {
    // One start at a time per account: two requests with the same key can't both miss the first one's kit.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`cafe-kit:${userId}`}))`);
    const [existing] = await tx
      .select()
      .from(schema.cafeKit)
      .where(and(eq(schema.cafeKit.userId, userId), eq(schema.cafeKit.startKey, input.startKey)));
    if (existing?.qrCodeId) return { ok: true, kitId: existing.id, qrCodeId: existing.qrCodeId, created: false } as const;
    const saved = await saveQrWithLayouts(
      tx,
      userId,
      {
        name: input.venue,
        model: "dynamic",
        content: { type: "website", url: parsed.url },
        destination: parsed.url,
        layouts: layoutsOf(input.designs, input.names),
        claimKey: `cafe-kit:${input.startKey}`,
      },
      prepare,
    );
    if (!saved.ok)
      return { ok: false, error: saved.error === "draft_limit" ? "draft_limit" : "field" in saved ? "invalid_url" : "invalid" } as const;
    const kitId = existing?.id ?? ids.newId();
    if (existing)
      await tx
        .update(schema.cafeKit)
        .set({ qrCodeId: saved.data.qrCodeId, updatedAt: sql`now()` })
        .where(eq(schema.cafeKit.id, kitId));
    else
      await tx
        .insert(schema.cafeKit)
        .values({ id: kitId, userId, path: "link", qrCodeId: saved.data.qrCodeId, step: "brand", startKey: input.startKey });
    return { ok: true, kitId, qrCodeId: saved.data.qrCodeId, created: true } as const;
  });
}

/** "I want to create a menu in HeyQR" → Open the menu builder: the kit, before its menu exists. Same key, same kit. */
export async function startMenuKit(
  db: Db,
  userId: string,
  startKey: string,
  ids: Ids,
): Promise<{ kitId: string; qrCodeId: string | null }> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`cafe-kit:${userId}`}))`);
    const [existing] = await tx
      .select()
      .from(schema.cafeKit)
      .where(and(eq(schema.cafeKit.userId, userId), eq(schema.cafeKit.startKey, startKey)));
    if (existing) return { kitId: existing.id, qrCodeId: existing.qrCodeId };
    const kitId = ids.newId();
    await tx.insert(schema.cafeKit).values({ id: kitId, userId, path: "menu" satisfies KitPath, step: "menu", startKey });
    return { kitId, qrCodeId: null };
  });
}

export type SaveMenuResult =
  { ok: true; qrCodeId: string; created: boolean } | { ok: false; error: "not_found" | "not_menu" | "invalid" | "draft_limit" };

/**
 * "Publish menu and return", first part: the menu built in the Hosted Menu flow becomes the kit's code (a Dynamic menu
 * page with the three pieces). Saved again (a second publish, a retry, a resumed builder) it updates the same code's
 * draft; the kit never gets a second code.
 */
export async function saveKitMenu(
  db: Db,
  userId: string,
  kitId: string,
  input: { name: string; content: HostedContent; designs: PieceDesigns; names: Record<KitPiece, string> },
  prepare?: { record?: PrepareRecord; content?: PrepareContent },
): Promise<SaveMenuResult> {
  if (input.content.type !== "menu") return { ok: false, error: "invalid" };
  return db.transaction(async (tx) => {
    const [kit] = await tx
      .select()
      .from(schema.cafeKit)
      .where(and(eq(schema.cafeKit.id, kitId), eq(schema.cafeKit.userId, userId)))
      .for("update");
    if (!kit) return { ok: false, error: "not_found" } as const;
    if (kit.path !== "menu") return { ok: false, error: "not_menu" } as const;
    if (kit.qrCodeId) {
      const [code] = await tx
        .select({ id: schema.qrCode.id, deletedAt: schema.qrCode.deletedAt })
        .from(schema.qrCode)
        .where(and(eq(schema.qrCode.id, kit.qrCodeId), eq(schema.qrCode.userId, userId)))
        .for("update");
      if (code && !code.deletedAt) {
        const stored = prepare?.content ? await prepare.content(tx, input.content) : input.content;
        if (!stored) return { ok: false, error: "invalid" } as const;
        await tx
          .update(schema.qrCode)
          .set({ content: stored, name: input.name, updatedAt: sql`now()` })
          .where(eq(schema.qrCode.id, code.id));
        return { ok: true, qrCodeId: code.id, created: false } as const;
      }
    }
    const saved = await saveQrWithLayouts(
      tx,
      userId,
      {
        name: input.name,
        model: "dynamic",
        content: input.content,
        layouts: layoutsOf(input.designs, input.names),
        claimKey: `cafe-kit:${kit.id}`,
      },
      prepare?.record,
      prepare?.content,
    );
    if (!saved.ok) return { ok: false, error: saved.error === "draft_limit" ? "draft_limit" : "invalid" } as const;
    await tx
      .update(schema.cafeKit)
      .set({ qrCodeId: saved.data.qrCodeId, step: laterStep("menu", kit.step, "brand"), updatedAt: sql`now()` })
      .where(eq(schema.cafeKit.id, kit.id));
    return { ok: true, qrCodeId: saved.data.qrCodeId, created: true } as const;
  });
}

export type SaveBrandResult = { ok: true; revisions: string[] } | { ok: false; error: "not_found" | "invalid" | "too_long" | "conflict" };

/** "Logo and colors" → Preview the kit: the same logo and colours on all three pieces (each a normal layout save). */
export async function saveKitBrand(
  db: Db,
  userId: string,
  kit: KitRow,
  designs: PieceDesigns,
  encodedFor: Parameters<typeof updateLayoutDesign>[3],
  prepare?: PrepareRecord,
): Promise<SaveBrandResult> {
  if (!kit.qrCodeId) return { ok: false, error: "not_found" };
  const layouts = await kitLayouts(db, kit.qrCodeId);
  if (layouts.length !== KIT_PIECES.length) return { ok: false, error: "not_found" };
  const revisions: string[] = [];
  for (const [i, piece] of KIT_PIECES.entries()) {
    const l = layouts[i];
    if (!l) return { ok: false, error: "not_found" };
    const d = designs[piece];
    const r = await updateLayoutDesign(
      db,
      userId,
      { qrCodeId: kit.qrCodeId, layoutId: l.id, layout: designToLayout(d), editor: designSettingsOf(d) },
      encodedFor,
      prepare,
    );
    if (!r.ok) return r;
    revisions.push(r.data.revision);
  }
  return { ok: true, revisions };
}

/**
 * Review "Code: Dynamic · recommended | Static" (design HEY-211 · 11–12), for an external menu link only: while the
 * code has never been live or bought, it can change kind. A hosted menu is always Dynamic.
 */
export async function setKitModel(db: Db, userId: string, kit: KitRow, model: "static" | "dynamic"): Promise<{ ok: boolean }> {
  if (!kit.qrCodeId || kit.path !== "link") return { ok: false };
  return db.transaction(async (tx) => {
    const [qr] = await tx
      .select()
      .from(schema.qrCode)
      .where(and(eq(schema.qrCode.id, kit.qrCodeId ?? ""), eq(schema.qrCode.userId, userId), isNull(schema.qrCode.deletedAt)))
      .for("update");
    if (!qr || qr.content.type !== "website") return { ok: false };
    if (qr.model === model) return { ok: true };
    if (qr.shortCode || qr.status !== "draft" || qr.purchasedAt || qr.printPackAt) return { ok: false };
    const destination = model === "dynamic" ? parseDestination(qr.content.url) : null;
    if (destination && !destination.ok) return { ok: false };
    await tx
      .update(schema.qrCode)
      .set({ model, destination: destination?.ok ? destination.url : null, updatedAt: sql`now()` })
      .where(eq(schema.qrCode.id, qr.id));
    return { ok: true };
  });
}

/**
 * Back on "Menu link" with a kit: the café's name, and the link while the code has never been live (a live code's
 * destination changes only through Change destination, which keeps its history and monitoring).
 */
export async function setKitLink(
  db: Db,
  userId: string,
  kit: KitRow,
  input: { url: string; venue: string },
): Promise<{ ok: boolean; error?: "invalid_url" | "live" }> {
  if (!kit.qrCodeId || kit.path !== "link") return { ok: false };
  const parsed = parseDestination(input.url);
  if (!parsed.ok) return { ok: false, error: "invalid_url" };
  return db.transaction(async (tx) => {
    const [qr] = await tx
      .select()
      .from(schema.qrCode)
      .where(and(eq(schema.qrCode.id, kit.qrCodeId ?? ""), eq(schema.qrCode.userId, userId), isNull(schema.qrCode.deletedAt)))
      .for("update");
    if (!qr || qr.content.type !== "website") return { ok: false };
    const name = input.venue.trim().slice(0, 60) || qr.name;
    if (qr.content.url === parsed.url) {
      await tx
        .update(schema.qrCode)
        .set({ name, updatedAt: sql`now()` })
        .where(eq(schema.qrCode.id, qr.id));
      return { ok: true };
    }
    if (qr.shortCode || qr.purchasedAt) return { ok: false, error: "live" as const };
    await tx
      .update(schema.qrCode)
      .set({
        name,
        content: { type: "website", url: parsed.url },
        destination: qr.model === "dynamic" ? parsed.url : null,
        updatedAt: sql`now()`,
      })
      .where(eq(schema.qrCode.id, qr.id));
    return { ok: true };
  });
}
