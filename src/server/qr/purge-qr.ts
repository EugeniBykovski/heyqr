import { and, asc, eq, inArray, isNotNull, lt, lte, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "../db/schema";
import { RESTORE_WINDOW_MS } from "./delete-qr";
import type { LogoStore } from "./logo-assets";

/*
 * Permanent QR cleanup. Delete stays a soft delete with Undo (delete-qr.ts); once the server's Undo window is over,
 * this removes the code for good. Plain module (no "server-only"): the cron route, the one-time script and the
 * PostgreSQL tests run the same code.
 *
 * What goes: the qr_code row and everything only it owns, through the schema's cascades (layouts, hosted versions,
 * scan counters, destination history, idempotency keys, phone tests, link monitoring, its placements and placement
 * files, Sold out states, cached export rows). Export objects the code owned alone are queued in storage_deletion in
 * the same transaction and removed afterwards, with retries.
 *
 * What stays: accounts, sessions, subscriptions, purchases, refunds, credits and allowance use; short-code
 * reservations (append-only, the slug is never reissued); uploaded files (user-owned and shareable: the existing asset
 * cleanup removes them once nothing refers to them); page reports and Café Kits (their link to the code becomes null).
 *
 * Blocked: a code that purchases, allowance use or credit history refers to is never removed (the schema would
 * cascade or detach financial history). It stays soft-deleted, hidden, and is reported. So is a code another live
 * code's placements are made from.
 */
type Db = NodePgDatabase<typeof schema>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Extra time after the Undo window before a code is removed (clock differences, requests in flight). */
export const PURGE_GRACE_MS = 60 * 60 * 1000;
export const PURGE_BATCH = 50;
/** Storage removals retry with growing waits, up to an hour apart. */
const RETRY_BASE_MS = 60_000;
const RETRY_MAX_MS = 60 * 60 * 1000;

export const purgeCutoff = (now: Date) => new Date(now.getTime() - RESTORE_WINDOW_MS - PURGE_GRACE_MS);

/** The tables a purge removes rows from (beyond qr_code), counted for the dry run. */
const OWNED = [
  "qr_layout",
  "export_file",
  "qr_hosted_version",
  "scan_daily",
  "destination_change",
  "api_idempotency_key",
  "phone_test",
  "link_check",
  "link_incident",
  "link_monitor",
  "placement",
  "placement_group",
  "placement_file",
  "menu_dish_availability",
] as const;
/** Rows that stay, with their link to the code set to null. */
const DETACHED = ["page_report", "cafe_kit"] as const;

const idList = (ids: readonly string[]) =>
  sql.join(
    ids.map((i) => sql`${i}`),
    sql`, `,
  );

/** Why codes can't be removed (financial history, or another code's placements: then `recordId` is that code). */
export type PurgeBlocker = { qrCodeId: string; table: "purchase" | "allowance_use" | "credit_ledger" | "placement"; recordId: string };

export async function purgeBlockers(db: Db | Tx, ids: readonly string[]): Promise<PurgeBlocker[]> {
  if (!ids.length) return [];
  const { rows } = await db.execute<PurgeBlocker>(sql`
    select * from (
      select qr_code_id as "qrCodeId", 'purchase' as "table", id as "recordId" from purchase where qr_code_id in (${idList(ids)})
      union all select qr_code_id, 'allowance_use', id from allowance_use where qr_code_id in (${idList(ids)})
      union all select qr_code_id, 'credit_ledger', id from credit_ledger where qr_code_id in (${idList(ids)})
      union all select source_qr_code_id, 'placement', qr_code_id from placement
        where source_qr_code_id in (${idList(ids)}) and qr_code_id not in (${idList(ids)})
    ) b order by "qrCodeId", "table", "recordId"`);
  return rows;
}

/** Soft-deleted codes past the Undo window (and the grace) that nothing blocks, oldest first. */
async function eligible(db: Db | Tx, cutoff: Date, limit: number): Promise<{ id: string; userId: string }[]> {
  return db
    .select({ id: schema.qrCode.id, userId: schema.qrCode.userId })
    .from(schema.qrCode)
    .where(
      and(
        isNotNull(schema.qrCode.deletedAt),
        lte(schema.qrCode.deletedAt, cutoff),
        sql`not exists (select 1 from purchase p where p.qr_code_id = "qr_code"."id")`,
        sql`not exists (select 1 from allowance_use a where a.qr_code_id = "qr_code"."id")`,
        sql`not exists (select 1 from credit_ledger c where c.qr_code_id = "qr_code"."id")`,
        sql`not exists (select 1 from placement pl where pl.source_qr_code_id = "qr_code"."id" and pl.qr_code_id <> "qr_code"."id")`,
      ),
    )
    .orderBy(asc(schema.qrCode.deletedAt), asc(schema.qrCode.id))
    .limit(limit);
}

/** Soft-deleted codes past the window that are blocked, with what blocks them (reported, never removed). */
export async function blockedPurges(db: Db, now: Date = new Date()): Promise<PurgeBlocker[]> {
  const rows = await db
    .select({ id: schema.qrCode.id })
    .from(schema.qrCode)
    .where(and(isNotNull(schema.qrCode.deletedAt), lte(schema.qrCode.deletedAt, purgeCutoff(now))));
  return purgeBlockers(
    db,
    rows.map((r) => r.id),
  );
}

export type PurgeScope = { ids: string[]; counts: Record<string, number>; detached: Record<string, number>; blocked: PurgeBlocker[] };

/** Rows per table a purge of these codes removes (and detaches), for the dry run. */
export async function purgeCounts(db: Db | Tx, ids: readonly string[]): Promise<Pick<PurgeScope, "counts" | "detached">> {
  const counts: Record<string, number> = { qr_code: ids.length };
  const detached: Record<string, number> = {};
  if (!ids.length) return { counts: { qr_code: 0, ...Object.fromEntries(OWNED.map((t) => [t, 0])) }, detached: {} };
  const one = async (q: ReturnType<typeof sql>) => Number((await db.execute<{ n: string }>(q)).rows[0]?.n ?? 0);
  const layouts = sql`(select id from qr_layout where qr_code_id in (${idList(ids)}))`;
  for (const t of OWNED) {
    counts[t] = await one(
      t === "export_file"
        ? sql`select count(*) as n from export_file where layout_id in ${layouts}`
        : t === "phone_test"
          ? sql`select count(*) as n from phone_test where qr_code_id in (${idList(ids)}) or layout_id in ${layouts}`
          : t === "placement"
            ? sql`select count(*) as n from placement where qr_code_id in (${idList(ids)}) or source_qr_code_id in (${idList(ids)})`
            : t === "placement_group"
              ? sql`select count(*) as n from placement_group where source_qr_code_id in (${idList(ids)})`
              : sql`select count(*) as n from ${sql.identifier(t)} where qr_code_id in (${idList(ids)})`,
    );
  }
  for (const t of DETACHED)
    detached[t] = await one(sql`select count(*) as n from ${sql.identifier(t)} where qr_code_id in (${idList(ids)})`);
  return { counts, detached };
}

/** What a purge would remove now: the eligible codes, their rows by table, and the blocked codes. Read-only. */
export async function purgeScope(db: Db, now: Date = new Date(), limit = 10_000): Promise<PurgeScope> {
  const ids = (await eligible(db, purgeCutoff(now), limit)).map((r) => r.id);
  return { ids, ...(await purgeCounts(db, ids)), blocked: await blockedPurges(db, now) };
}

export type PurgeBatch = { purged: string[]; queuedFiles: number };

/**
 * One bounded batch. Locks the owners' account rows and then the code rows in the same order as Undo
 * (restoreQrCodes), so the two run one after the other; rechecks under the lock that each code is still deleted, past
 * the window, and unblocked, so a successful Undo always wins. Deleting an already-deleted code finds nothing, so a
 * retried or overlapping run is harmless.
 */
export async function purgeBatch(db: Db, now: Date = new Date(), limit = PURGE_BATCH): Promise<PurgeBatch> {
  const cutoff = purgeCutoff(now);
  return db.transaction(async (tx) => {
    const picked = await eligible(tx, cutoff, limit);
    if (!picked.length) return { purged: [], queuedFiles: 0 };
    const owners = [...new Set(picked.map((p) => p.userId))].sort();
    await tx
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(inArray(schema.user.id, owners))
      .orderBy(asc(schema.user.id))
      .for("update");
    const locked = await tx
      .select({ id: schema.qrCode.id, deletedAt: schema.qrCode.deletedAt })
      .from(schema.qrCode)
      .where(
        inArray(
          schema.qrCode.id,
          picked.map((p) => p.id),
        ),
      )
      .orderBy(asc(schema.qrCode.id))
      .for("update");
    const stillDeleted = locked.filter((r) => r.deletedAt !== null && r.deletedAt.getTime() <= cutoff.getTime()).map((r) => r.id);
    const blocked = new Set((await purgeBlockers(tx, stillDeleted)).map((b) => b.qrCodeId));
    const ids = stillDeleted.filter((id) => !blocked.has(id));
    if (!ids.length) return { purged: [], queuedFiles: 0 };
    // Export objects only these codes refer to; a key another code's export also uses stays.
    const { rows: files } = await tx.execute<{ key: string }>(sql`
      select distinct e.storage_key as key from export_file e join qr_layout l on l.id = e.layout_id
      where l.qr_code_id in (${idList(ids)})
        and not exists (
          select 1 from export_file e2 join qr_layout l2 on l2.id = e2.layout_id
          where e2.storage_key = e.storage_key and l2.qr_code_id not in (${idList(ids)})
        )`);
    if (files.length)
      await tx
        .insert(schema.storageDeletion)
        .values(files.map((f) => ({ storageKey: f.key, reason: "qr_purge" })))
        .onConflictDoNothing();
    await tx.delete(schema.qrCode).where(and(inArray(schema.qrCode.id, ids), isNotNull(schema.qrCode.deletedAt)));
    return { purged: ids, queuedFiles: files.length };
  });
}

export type StorageRun = { removed: number; failed: number };

/**
 * Removes queued storage objects. Each row is claimed under a skip-locked lock (two runs never take the same one); a
 * success deletes the row, a failure keeps it with its error and a later retry time. Removing an object that's
 * already gone succeeds, so a retry after a lost answer is safe.
 */
export async function processStorageDeletions(db: Db, store: LogoStore, now: Date = new Date(), limit = 100): Promise<StorageRun> {
  let removed = 0;
  let failed = 0;
  const due = await db
    .select()
    .from(schema.storageDeletion)
    .where(lte(schema.storageDeletion.nextAttemptAt, now))
    .orderBy(asc(schema.storageDeletion.nextAttemptAt))
    .limit(limit);
  for (const row of due) {
    await db.transaction(async (tx) => {
      const [claimed] = await tx
        .select()
        .from(schema.storageDeletion)
        .where(and(eq(schema.storageDeletion.storageKey, row.storageKey), lte(schema.storageDeletion.nextAttemptAt, now)))
        .for("update", { skipLocked: true });
      if (!claimed) return;
      try {
        await store.remove(claimed.storageKey);
        await tx.delete(schema.storageDeletion).where(eq(schema.storageDeletion.storageKey, claimed.storageKey));
        removed++;
      } catch (error) {
        const wait = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** claimed.attempts);
        await tx
          .update(schema.storageDeletion)
          .set({
            attempts: claimed.attempts + 1,
            lastError: (error instanceof Error ? error.message || error.name : String(error)).slice(0, 500),
            nextAttemptAt: new Date(now.getTime() + wait),
          })
          .where(eq(schema.storageDeletion.storageKey, claimed.storageKey));
        failed++;
      }
    });
  }
  return { removed, failed };
}

export type PurgeRun = { purged: number; queuedFiles: number; files: StorageRun; blocked: number; batches: number };

/** The scheduled run: bounded batches within a time budget, then the storage queue. Counts only. */
export async function runQrPurge(
  db: Db,
  store: LogoStore | null,
  opts: { now?: Date; budgetMs?: number; maxBatches?: number } = {},
): Promise<PurgeRun> {
  const now = opts.now ?? new Date();
  const started = Date.now();
  let purged = 0;
  let queuedFiles = 0;
  let batches = 0;
  while (batches < (opts.maxBatches ?? 20) && Date.now() - started < (opts.budgetMs ?? 40_000)) {
    const b = await purgeBatch(db, now);
    batches++;
    purged += b.purged.length;
    queuedFiles += b.queuedFiles;
    if (b.purged.length < PURGE_BATCH) break;
  }
  const files = store ? await processStorageDeletions(db, store, now) : { removed: 0, failed: 0 };
  return { purged, queuedFiles, files, blocked: new Set((await blockedPurges(db, now)).map((b) => b.qrCodeId)).size, batches };
}

/** Old drafts that were never deleted: listed for an explicit decision, never selected by age or status alone. */
export async function oldUndeletedDrafts(db: Db, olderThan: Date) {
  return db
    .select({ id: schema.qrCode.id, userId: schema.qrCode.userId, name: schema.qrCode.name, updatedAt: schema.qrCode.updatedAt })
    .from(schema.qrCode)
    .where(and(eq(schema.qrCode.status, "draft"), sql`${schema.qrCode.deletedAt} is null`, lt(schema.qrCode.updatedAt, olderThan)))
    .orderBy(asc(schema.qrCode.updatedAt));
}
