import { layoutCapacity } from "@heyqr/qr-core";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { KIT_PIECES, type KitPiece } from "../../entities/cafe-kit/model/pieces";
import type { KitRevisionLabel, KitSeason } from "../../entities/cafe-kit/model/seasons";
import { designToLayout, type EditorDesign } from "../../entities/qr/model/design";
import { createLayoutRecord, designSettingsOf, type LayoutRecordDesign } from "../../entities/qr/model/design-schema";
import * as schema from "../db/schema";
import type { PrepareRecord } from "../qr/update-layout";

/*
 * HEY-218 seasonal reprints: the kit's layout history and the one write that applies a seasonal design. Everything
 * printed stays the same: the kit's code (its short link, destination, menu, schedule, sold-out dishes, translations,
 * allergens and scans) and each placement's own code. Only the three pieces' designs change, on the kit's code and on
 * every placement's copy of them, and the design before the change is kept as a revision, so its files can still be
 * downloaded. Plain module (no "server-only") so the PostgreSQL tests exercise the same functions as the actions.
 */

type Db = NodePgDatabase<typeof schema>;
type QrRow = typeof schema.qrCode.$inferSelect;
export type KitRevision = typeof schema.cafeKitRevision.$inferSelect;

/** The owner's kit revisions, newest first (another account's kit has none). */
export async function kitRevisions(db: Db, userId: string, kitId: string): Promise<KitRevision[]> {
  return db
    .select()
    .from(schema.cafeKitRevision)
    .where(and(eq(schema.cafeKitRevision.kitId, kitId), eq(schema.cafeKitRevision.userId, userId)))
    .orderBy(desc(schema.cafeKitRevision.number));
}

/** One of the owner's kit revisions by its number, or null. */
export async function kitRevision(db: Db, userId: string, kitId: string, number: number): Promise<KitRevision | null> {
  if (!Number.isSafeInteger(number) || number < 1) return null;
  const [row] = await db
    .select()
    .from(schema.cafeKitRevision)
    .where(
      and(eq(schema.cafeKitRevision.kitId, kitId), eq(schema.cafeKitRevision.userId, userId), eq(schema.cafeKitRevision.number, number)),
    );
  return row ?? null;
}

/** Whether a revision's designs are exactly the kit's current ones (its files are the current files). */
export const sameDesigns = (a: readonly { design: LayoutRecordDesign }[], b: readonly { design: LayoutRecordDesign }[]) =>
  a.length === b.length && a.every((p, i) => JSON.stringify(p.design) === JSON.stringify(b[i]?.design));

export type ApplySeasonResult =
  { ok: true; number: number; created: boolean } | { ok: false; error: "not_found" | "invalid" | "too_long" | "key_reused" };

/**
 * "Apply Winter 2026" (design HEY-218 · 1–2): saves the season's designs as a new revision of all three pieces, in one
 * transaction, for the kit's owner only.
 * - The design before it is kept first: the launch design on a kit's first reprint, or the owner's own edits made in
 *   the editor since the last revision.
 * - The kit's three layouts get the new designs (their ids, names, order and sizes stay), and so does every
 *   placement's copy of them, each still drawn with its own short link.
 * - The QR records are not touched: no content, model, link, destination, status, payment or scan changes.
 * - The same request key returns the revision it made (a double click, a retry after a lost answer); applying the
 *   designs the kit already has makes nothing new.
 */
export async function applySeason(
  db: Db,
  userId: string,
  kitId: string,
  input: { season: KitSeason; designs: Record<KitPiece, EditorDesign>; requestKey: string },
  encodedFor: (qr: QrRow) => string,
  prepare?: PrepareRecord,
): Promise<ApplySeasonResult> {
  if (!/^[\w-]{8,64}$/.test(input.requestKey)) return { ok: false, error: "invalid" };
  const records = KIT_PIECES.map((p) => createLayoutRecord(designToLayout(input.designs[p]), designSettingsOf(input.designs[p])));
  if (records.some((r) => !r)) return { ok: false, error: "invalid" };
  return db.transaction(async (tx) => {
    // The kit row first: two applies of the same kit run one after the other.
    const [kit] = await tx
      .select()
      .from(schema.cafeKit)
      .where(and(eq(schema.cafeKit.id, kitId), eq(schema.cafeKit.userId, userId)))
      .for("update");
    if (!kit?.qrCodeId) return { ok: false, error: "not_found" } as const;
    const [again] = await tx
      .select()
      .from(schema.cafeKitRevision)
      .where(and(eq(schema.cafeKitRevision.kitId, kit.id), eq(schema.cafeKitRevision.requestKey, input.requestKey)));
    if (again)
      return again.label === input.season
        ? ({ ok: true, number: again.number, created: false } as const)
        : ({ ok: false, error: "key_reused" } as const);
    const [qr] = await tx
      .select()
      .from(schema.qrCode)
      .where(and(eq(schema.qrCode.id, kit.qrCodeId), eq(schema.qrCode.userId, userId), isNull(schema.qrCode.deletedAt)))
      .for("update");
    if (!qr) return { ok: false, error: "not_found" } as const;
    const layouts = await tx
      .select()
      .from(schema.qrLayout)
      .where(eq(schema.qrLayout.qrCodeId, qr.id))
      .orderBy(asc(schema.qrLayout.sortOrder))
      .limit(KIT_PIECES.length)
      .for("update");
    if (layouts.length !== KIT_PIECES.length) return { ok: false, error: "not_found" } as const;

    // The placements' own codes and their copies of the three pieces (same order).
    const placements = await tx
      .select({ qr: schema.qrCode })
      .from(schema.placement)
      .innerJoin(schema.qrCode, eq(schema.qrCode.id, schema.placement.qrCodeId))
      .where(and(eq(schema.placement.sourceQrCodeId, qr.id), eq(schema.qrCode.userId, userId), isNull(schema.qrCode.deletedAt)));
    const copies = placements.length
      ? await tx
          .select()
          .from(schema.qrLayout)
          .where(
            inArray(
              schema.qrLayout.qrCodeId,
              placements.map((p) => p.qr.id),
            ),
          )
          .orderBy(asc(schema.qrLayout.sortOrder))
          .for("update")
      : [];

    // The new designs must fit every link that will print them.
    const stored: LayoutRecordDesign[] = [];
    for (const record of records) {
      if (!record) return { ok: false, error: "invalid" } as const;
      for (const code of [qr, ...placements.map((p) => p.qr)])
        if (!layoutCapacity(record.layout, encodedFor(code)).ok) return { ok: false, error: "too_long" } as const;
      const design = prepare ? await prepare(tx, record) : record;
      if (!design) return { ok: false, error: "invalid" } as const;
      stored.push(design);
    }

    const history = await tx
      .select()
      .from(schema.cafeKitRevision)
      .where(eq(schema.cafeKitRevision.kitId, kit.id))
      .orderBy(desc(schema.cafeKitRevision.number));
    const current = layouts.map((l, i) => ({ piece: KIT_PIECES[i] ?? "tableTent", layoutId: l.id, name: l.name, design: l.design }));
    const next = layouts.map((l, i) => ({
      piece: KIT_PIECES[i] ?? "tableTent",
      layoutId: l.id,
      name: l.name,
      design: stored[i] ?? l.design,
    }));
    let number = history[0]?.number ?? 0;
    const save = async (label: KitRevisionLabel, pieces: schema.KitRevisionPiece[], requestKey: string | null) => {
      number += 1;
      await tx.insert(schema.cafeKitRevision).values({ id: crypto.randomUUID(), kitId: kit.id, userId, number, label, pieces, requestKey });
    };
    // Keep the design that is being replaced, unless the latest revision already is it.
    const latest = history[0];
    if (!latest || !sameDesigns(latest.pieces, current)) {
      if (sameDesigns(current, next)) {
        // Nothing to replace with: the kit already has these designs. Record them as the season (once).
        await save(input.season, current, input.requestKey);
        return { ok: true, number, created: true } as const;
      }
      await save(latest ? "edited" : "launch", current, null);
    } else if (latest.label === input.season || sameDesigns(latest.pieces, next))
      // The kit already shows this season: nothing new (its files are the latest revision's).
      return { ok: true, number: latest.number, created: false } as const;

    for (const [i, l] of layouts.entries())
      await tx
        .update(schema.qrLayout)
        .set({ design: stored[i] ?? l.design, updatedAt: sql`now()` })
        .where(eq(schema.qrLayout.id, l.id));
    for (const p of placements) {
      const own = copies.filter((c) => c.qrCodeId === p.qr.id).slice(0, KIT_PIECES.length);
      for (const [i, l] of own.entries())
        await tx
          .update(schema.qrLayout)
          .set({ design: stored[i] ?? l.design, updatedAt: sql`now()` })
          .where(eq(schema.qrLayout.id, l.id));
    }
    await save(input.season, next, input.requestKey);
    await tx
      .update(schema.qrCode)
      .set({ updatedAt: sql`now()` })
      .where(eq(schema.qrCode.id, qr.id));
    await tx
      .update(schema.cafeKit)
      .set({ updatedAt: sql`now()` })
      .where(eq(schema.cafeKit.id, kit.id));
    return { ok: true, number, created: true } as const;
  });
}

/** All scans so far of the owner's codes (the kit's and its placements'), from scan_daily like every scan count. */
export async function totalScans(db: Db, userId: string, qrCodeIds: string[]): Promise<number> {
  if (!qrCodeIds.length) return 0;
  const [row] = await db
    .select({ n: sql<number>`coalesce(sum(${schema.scanDaily.count}), 0)::int` })
    .from(schema.scanDaily)
    .innerJoin(schema.qrCode, eq(schema.qrCode.id, schema.scanDaily.qrCodeId))
    .where(and(inArray(schema.scanDaily.qrCodeId, qrCodeIds), eq(schema.qrCode.userId, userId)));
  return Number(row?.n ?? 0);
}
