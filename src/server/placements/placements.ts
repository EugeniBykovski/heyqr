import { createHash } from "node:crypto";
import { and, asc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { isHostedContent } from "../../entities/qr/model/hosted";
import { accountUsage } from "../billing/allowances";
import * as schema from "../db/schema";
import { parseDestination } from "../qr/destination";
import { assignShortCode } from "../qr/short-code";

/*
 * HEY-210 QR placements (plain module: the PostgreSQL tests run it). One source Dynamic code, printed in several
 * places: each placement is its own active Dynamic code with its own short link and scans, a copy of the source's
 * layouts and destination at creation. The source code, its link and its scans are left alone.
 *
 * Creation is one transaction that locks the account row first (the order every quota path uses, as
 * activateDynamicCode does), so a concurrent batch or activation waits and then sees the slots this one used. It is
 * all-or-nothing and keyed by the owner's idempotency key: the same request again returns the same group.
 */
type Db = NodePgDatabase<typeof schema>;

export const MAX_PLACEMENTS = 10;
export const MAX_NAME = 40;
export const EXPORT_FORMATS = ["png", "svg"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export type NameProblem = "empty" | "duplicate" | "too_long" | "exists";

/** The names as they will be saved (trimmed, inner spaces collapsed), with a problem per row where there is one. */
export function checkNames(
  raw: string[],
  existing: string[] = [],
): { names: string[]; problems: { index: number; problem: NameProblem }[] } {
  const names = raw.map((n) => n.replace(/\s+/g, " ").trim());
  const taken = new Set(existing.map((n) => n.toLocaleLowerCase()));
  const seen = new Map<string, number>();
  const problems: { index: number; problem: NameProblem }[] = [];
  names.forEach((name, index) => {
    const key = name.toLocaleLowerCase();
    if (!name) problems.push({ index, problem: "empty" });
    else if ([...name].length > MAX_NAME) problems.push({ index, problem: "too_long" });
    else if (taken.has(key)) problems.push({ index, problem: "exists" });
    else if (seen.has(key)) problems.push({ index, problem: "duplicate" });
    if (name && !seen.has(key)) seen.set(key, index);
  });
  return { names, problems };
}

/** Why a code can't have placements: they copy a Dynamic code's web destination (hosted pages aren't supported). */
export type SourceProblem = "not_found" | "not_dynamic" | "hosted" | "no_destination" | "taken_down";

type QrRow = typeof schema.qrCode.$inferSelect;
export function sourceProblem(qr: QrRow | undefined): SourceProblem | null {
  if (!qr || qr.deletedAt) return "not_found";
  if (qr.model !== "dynamic") return "not_dynamic";
  if (isHostedContent(qr.content)) return "hosted";
  if (qr.takenDownAt) return "taken_down";
  if (!qr.destination || !parseDestination(qr.destination).ok) return "no_destination";
  return null;
}

export type Slots = { used: number; limit: number; available: number };

export type CreateResult =
  | { ok: true; groupId: string; created: boolean; codes: { qrCodeId: string; name: string; shortCode: string }[] }
  | { ok: false; error: SourceProblem | "no_plan" | "key_reused" | "too_many" }
  | { ok: false; error: "invalid"; problems: { index: number; problem: NameProblem }[] }
  | { ok: false; error: "limit"; slots: Slots; required: number };

const requestHash = (sourceId: string, names: string[]) =>
  createHash("sha256")
    .update(JSON.stringify([sourceId, names.map((n) => n.toLocaleLowerCase())]))
    .digest("hex");

export async function createPlacements(
  db: Db,
  input: { userId: string; sourceQrCodeId: string; names: string[]; idempotencyKey: string },
  ids: { newId: () => string; newShortCode: () => string },
): Promise<CreateResult> {
  const { userId, sourceQrCodeId } = input;
  if (!/^[\w-]{8,64}$/.test(input.idempotencyKey)) return { ok: false, error: "key_reused" };
  return db.transaction(async (tx) => {
    // The account row first: every path that uses a Dynamic slot (activation, fulfilment, this) locks it first.
    await tx.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.id, userId)).for("update");
    const [source] = await tx
      .select()
      .from(schema.qrCode)
      .where(and(eq(schema.qrCode.id, sourceQrCodeId), eq(schema.qrCode.userId, userId), isNull(schema.qrCode.deletedAt)))
      .for("update");
    const problem = sourceProblem(source);
    if (problem || !source) return { ok: false as const, error: problem ?? ("not_found" as const) };

    const existing = await tx.query.placement.findMany({ where: eq(schema.placement.sourceQrCodeId, sourceQrCodeId) });
    const prior = await tx.query.placementGroup.findFirst({
      where: and(eq(schema.placementGroup.userId, userId), eq(schema.placementGroup.idempotencyKey, input.idempotencyKey)),
    });
    const trimmed = input.names.map((n) => n.replace(/\s+/g, " ").trim());
    if (prior) {
      // The same submission again (a double click, a retry after a lost answer): its group, nothing new.
      if (prior.sourceQrCodeId !== sourceQrCodeId || prior.requestHash !== requestHash(sourceQrCodeId, trimmed))
        return { ok: false as const, error: "key_reused" as const };
      return { ok: true as const, groupId: prior.id, created: false, codes: await groupCodes(tx as unknown as Db, prior.id) };
    }
    if (trimmed.length === 0 || trimmed.length > MAX_PLACEMENTS) return { ok: false as const, error: "too_many" as const };
    const checked = checkNames(
      trimmed,
      existing.map((p) => p.name),
    );
    if (checked.problems.length) return { ok: false as const, error: "invalid" as const, problems: checked.problems };

    // Slots: the account's live Dynamic codes (the source too, when it is live) plus every placement in this batch.
    const usage = await accountUsage(tx as unknown as Db, userId);
    if (!usage.plan) return { ok: false as const, error: "no_plan" as const };
    const slots: Slots = {
      used: usage.dynamic.used,
      limit: usage.dynamic.limit,
      available: Math.max(0, usage.dynamic.limit - usage.dynamic.used),
    };
    if (slots.used + checked.names.length > slots.limit)
      return { ok: false as const, error: "limit" as const, slots, required: checked.names.length };

    const layouts = await tx.query.qrLayout.findMany({
      where: eq(schema.qrLayout.qrCodeId, sourceQrCodeId),
      orderBy: [asc(schema.qrLayout.sortOrder)],
    });
    const groupId = ids.newId();
    await tx.insert(schema.placementGroup).values({
      id: groupId,
      userId,
      sourceQrCodeId,
      idempotencyKey: input.idempotencyKey,
      requestHash: requestHash(sourceQrCodeId, checked.names),
    });
    const codes: { qrCodeId: string; name: string; shortCode: string }[] = [];
    for (const [i, name] of checked.names.entries()) {
      const id = ids.newId();
      await tx.insert(schema.qrCode).values({
        id,
        userId,
        name: `${source.name} · ${name}`,
        content: source.content,
        model: "dynamic",
        status: "active",
        destination: source.destination,
        isTrial: false,
      });
      // The source's design, layout for layout: every copy is drawn with the placement's own short link.
      if (layouts.length)
        await tx
          .insert(schema.qrLayout)
          .values(layouts.map((l) => ({ id: ids.newId(), qrCodeId: id, name: l.name, design: l.design, sortOrder: l.sortOrder })));
      const shortCode = await assignShortCode(tx, id, ids.newShortCode);
      await tx.insert(schema.placement).values({ qrCodeId: id, groupId, sourceQrCodeId, name, position: existing.length + i });
      codes.push({ qrCodeId: id, name, shortCode });
    }
    return { ok: true as const, groupId, created: true, codes };
  });
}

async function groupCodes(db: Db, groupId: string) {
  const rows = await db
    .select({ qrCodeId: schema.placement.qrCodeId, name: schema.placement.name, shortCode: schema.qrCode.shortCode })
    .from(schema.placement)
    .innerJoin(schema.qrCode, eq(schema.qrCode.id, schema.placement.qrCodeId))
    .where(eq(schema.placement.groupId, groupId))
    .orderBy(asc(schema.placement.position));
  return rows.map((r) => ({ ...r, shortCode: r.shortCode ?? "" }));
}

/** The owner's placements of a source code, in the order they were created (deleted codes left out). */
export async function placementsOf(db: Db, userId: string, sourceQrCodeId: string) {
  return db
    .select({
      qrCodeId: schema.placement.qrCodeId,
      name: schema.placement.name,
      position: schema.placement.position,
      shortCode: schema.qrCode.shortCode,
      status: schema.qrCode.status,
      destination: schema.qrCode.destination,
      createdAt: schema.placement.createdAt,
    })
    .from(schema.placement)
    .innerJoin(schema.qrCode, eq(schema.qrCode.id, schema.placement.qrCodeId))
    .where(and(eq(schema.placement.sourceQrCodeId, sourceQrCodeId), eq(schema.qrCode.userId, userId), isNull(schema.qrCode.deletedAt)))
    .orderBy(asc(schema.placement.position));
}

/**
 * Scans per placement between two UTC days, inclusive (the same UTC-day convention as QR details and My QR codes).
 * Every placement is listed, with 0 when nothing was scanned. Counts come from scan_daily only: the production scan
 * path writes it, phone tests and link checks never do.
 */
export async function scansByPlacement(db: Db, userId: string, sourceQrCodeId: string, from: string, to: string) {
  const list = await placementsOf(db, userId, sourceQrCodeId);
  if (!list.length) return [];
  const rows = await db
    .select({ qrCodeId: schema.scanDaily.qrCodeId, n: sql<number>`sum(${schema.scanDaily.count})::int` })
    .from(schema.scanDaily)
    .where(
      and(
        inArray(
          schema.scanDaily.qrCodeId,
          list.map((p) => p.qrCodeId),
        ),
        gte(schema.scanDaily.day, from),
        lte(schema.scanDaily.day, to),
      ),
    )
    .groupBy(schema.scanDaily.qrCodeId);
  return list.map((p) => ({ ...p, scans: rows.find((r) => r.qrCodeId === p.qrCodeId)?.n ?? 0 }));
}

/** A placement's export file: what the ZIP holds (or why not). */
export type FileState = {
  qrCodeId: string;
  layoutId: string;
  format: ExportFormat;
  name: string;
  status: "ready" | "failed" | "pending";
  error: string | null;
};

type RenderFile = (code: { qrCodeId: string; layoutId: string; format: ExportFormat }) => Promise<{ name: string; data: Buffer }>;

/**
 * Prepares the placements ZIP's files. A file already rendered for its layout's current revision is kept as it is;
 * a missing, failed or stale one is rendered (once) and stored, or recorded as failed with its reason. A retry thus
 * renders only what failed, never recreates a placement, uses a slot or discards a ready file.
 */
export async function prepareFiles(
  db: Db,
  userId: string,
  sourceQrCodeId: string,
  render: RenderFile,
  newId: () => string,
): Promise<FileState[]> {
  const list = await placementsOf(db, userId, sourceQrCodeId);
  if (!list.length) return [];
  const layouts = await db.query.qrLayout.findMany({
    where: inArray(
      schema.qrLayout.qrCodeId,
      list.map((p) => p.qrCodeId),
    ),
    orderBy: [asc(schema.qrLayout.sortOrder)],
  });
  const stored = await db.query.placementFile.findMany({
    where: inArray(
      schema.placementFile.qrCodeId,
      list.map((p) => p.qrCodeId),
    ),
    columns: { data: false },
  });
  const out: FileState[] = [];
  for (const p of list)
    for (const l of layouts.filter((x) => x.qrCodeId === p.qrCodeId))
      for (const format of EXPORT_FORMATS) {
        const revision = l.updatedAt.toISOString();
        const have = stored.find((f) => f.qrCodeId === p.qrCodeId && f.layoutId === l.id && f.format === format);
        if (have?.status === "ready" && have.revision === revision) {
          out.push({ qrCodeId: p.qrCodeId, layoutId: l.id, format, name: have.name, status: "ready", error: null });
          continue;
        }
        let row: { status: "ready" | "failed"; name: string; data: Buffer | null; error: string | null };
        try {
          const file = await render({ qrCodeId: p.qrCodeId, layoutId: l.id, format });
          row = { status: "ready", name: file.name, data: file.data, error: null };
        } catch (e) {
          row = {
            status: "failed",
            name: have?.name ?? `${p.name}.${format}`,
            data: null,
            error: e instanceof Error ? e.name : "render_failed",
          };
        }
        await db
          .insert(schema.placementFile)
          .values({ id: newId(), qrCodeId: p.qrCodeId, layoutId: l.id, format, revision, ...row })
          .onConflictDoUpdate({
            target: [schema.placementFile.qrCodeId, schema.placementFile.layoutId, schema.placementFile.format],
            set: { revision, ...row, attempts: sql`${schema.placementFile.attempts} + 1`, updatedAt: sql`now()` },
          });
        out.push({ qrCodeId: p.qrCodeId, layoutId: l.id, format, name: row.name, status: row.status, error: row.error });
      }
  return out;
}

/** The current state of the ZIP's files without rendering anything (for the page). */
export async function fileStates(db: Db, userId: string, sourceQrCodeId: string): Promise<FileState[]> {
  const list = await placementsOf(db, userId, sourceQrCodeId);
  if (!list.length) return [];
  const ids = list.map((p) => p.qrCodeId);
  const [layouts, stored] = await Promise.all([
    db.query.qrLayout.findMany({ where: inArray(schema.qrLayout.qrCodeId, ids), orderBy: [asc(schema.qrLayout.sortOrder)] }),
    db.query.placementFile.findMany({ where: inArray(schema.placementFile.qrCodeId, ids), columns: { data: false } }),
  ]);
  const out: FileState[] = [];
  for (const p of list)
    for (const l of layouts.filter((x) => x.qrCodeId === p.qrCodeId))
      for (const format of EXPORT_FORMATS) {
        const have = stored.find((f) => f.qrCodeId === p.qrCodeId && f.layoutId === l.id && f.format === format);
        const fresh = have && have.revision === l.updatedAt.toISOString();
        out.push({
          qrCodeId: p.qrCodeId,
          layoutId: l.id,
          format,
          name: have?.name ?? `${p.name}.${format}`,
          status: fresh ? have.status : "pending",
          error: fresh ? have.error : null,
        });
      }
  return out;
}

/** The ready files of the owner's placements (current revisions only), for the ZIP. */
export async function readyFiles(db: Db, userId: string, sourceQrCodeId: string): Promise<{ name: string; data: Buffer }[]> {
  const states = await fileStates(db, userId, sourceQrCodeId);
  const ready = states.filter((s) => s.status === "ready");
  if (!ready.length) return [];
  const rows = await db.query.placementFile.findMany({
    where: and(
      inArray(
        schema.placementFile.qrCodeId,
        ready.map((r) => r.qrCodeId),
      ),
      eq(schema.placementFile.status, "ready"),
    ),
  });
  return ready.flatMap((r) => {
    const row = rows.find((x) => x.qrCodeId === r.qrCodeId && x.layoutId === r.layoutId && x.format === r.format);
    return row?.data ? [{ name: row.name, data: row.data }] : [];
  });
}
