import { and, desc, eq, inArray, isNull, notInArray, or, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { HOSTED_TYPES } from "../../entities/qr/model/hosted";
import { accessSubscription } from "../billing/access";
import * as schema from "../db/schema";
import { parseDestination } from "../qr/destination";
import type { ProbeResult } from "./probe";

/*
 * HEY-209 destination monitoring: the state machine, on the database (plain module: the PostgreSQL tests run it).
 *
 * Policy (design "QR after printing", handoff §2):
 * - Monitored: active Dynamic codes with a website destination and a short link, not taken down, whose owner has a
 *   Starter or Studio plan (accessSubscription, the rule the short link itself uses). Hosted pages, paused, deleted,
 *   draft, trial-only and plan-less codes aren't checked.
 * - Cadence: every CHECK_EVERY minutes; after one failure the next check comes after RECHECK_AFTER_FAILURE minutes.
 * - A failure is conclusive when a guest would see an error too (probe.ts). FAILURE_THRESHOLD conclusive failures in
 *   a row of the same destination revision open one incident and one "down" email; inconclusive checks (the checker
 *   blocked or rate-limited, our own network) neither count nor reset the streak.
 * - The first success closes the incident: "recovered" (and one "works again" email) when the same destination came
 *   back, "fixed" (no email) when the owner changed the destination. A later outage opens a new incident.
 * Concurrency: due monitors are claimed with FOR UPDATE SKIP LOCKED and a lease token; a result is written only by the
 * run that holds the lease and only if the code still has the destination revision that was checked.
 */
type Db = NodePgDatabase<typeof schema>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export const CHECK_EVERY = 10;
export const RECHECK_AFTER_FAILURE = 5;
export const FAILURE_THRESHOLD = 2;
export const LEASE_SECONDS = 90;
/** Recent checks kept per code (the owner's "Recent checks" list). */
export const KEEP_CHECKS = 20;
export const EMAIL_MAX_ATTEMPTS = 6;
export const EMAIL_LEASE_SECONDS = 120;
/** A closed incident still shows as "Back up" / "Fixed" for this long. */
export const RECENT_INCIDENT_HOURS = 24;

const minutes = (n: number) => sql`now() + make_interval(mins => ${n})`;

/** Codes that could be monitored, before the owner's plan is checked (that needs the subscription rule, in JS). */
const candidate = and(
  eq(schema.qrCode.model, "dynamic"),
  eq(schema.qrCode.status, "active"),
  isNull(schema.qrCode.deletedAt),
  isNull(schema.qrCode.takenDownAt),
  sql`${schema.qrCode.destination} is not null`,
  sql`${schema.qrCode.shortCode} is not null`,
  notInArray(sql<string>`coalesce(${schema.qrCode.content}->>'type', '')`, [...HOSTED_TYPES]),
);

/** Adds a monitor for every candidate code that has none yet, due now. Returns how many were added. */
export async function syncMonitors(db: Db): Promise<number> {
  const res = await db.execute(sql`
    insert into link_monitor (qr_code_id, destination, revision, next_check_at)
    select ${schema.qrCode.id}, ${schema.qrCode.destination}, ${schema.qrCode.destinationRevision}, now()
    from ${schema.qrCode} where ${candidate}
    on conflict (qr_code_id) do nothing`);
  return res.rowCount ?? 0;
}

export type Claim = { qrCodeId: string; userId: string; destination: string; revision: number; token: string };

/**
 * Claims up to `limit` due monitors for this run (`token`): overlapping runs skip each other's rows, and an expired
 * lease (a run that died) is claimed again. Each claim carries the code's current destination and revision.
 */
export async function claimDue(db: Db, limit: number, token: string): Promise<Claim[]> {
  const res = await db.execute<{ qr_code_id: string; user_id: string; destination: string; revision: number }>(sql`
    with due as (
      select m.qr_code_id from link_monitor m
      where m.next_check_at <= now() and (m.lease_until is null or m.lease_until < now())
      order by m.next_check_at
      limit ${limit}
      for update of m skip locked
    )
    update link_monitor m set lease_token = ${token}, lease_until = now() + make_interval(secs => ${LEASE_SECONDS})
    from due, qr_code q
    where m.qr_code_id = due.qr_code_id and q.id = m.qr_code_id
    returning m.qr_code_id, q.user_id, coalesce(q.destination, m.destination) as destination, q.destination_revision as revision`);
  return res.rows.map((r) => ({
    qrCodeId: r.qr_code_id,
    userId: r.user_id,
    destination: r.destination,
    revision: Number(r.revision),
    token,
  }));
}

/** Why a claimed code isn't checked now, or null when it is monitored. The same rules as the short link's access. */
export async function ineligibility(
  db: Db | Tx,
  qrCodeId: string,
  now: Date = new Date(),
): Promise<null | "gone" | "not_dynamic" | "paused" | "inactive" | "hosted" | "no_destination" | "taken_down" | "no_plan"> {
  const qr = await db.query.qrCode.findFirst({ where: eq(schema.qrCode.id, qrCodeId) });
  if (!qr || qr.deletedAt) return "gone";
  if (qr.model !== "dynamic") return "not_dynamic";
  if (qr.takenDownAt) return "taken_down";
  if (qr.status === "paused") return "paused";
  if (qr.status !== "active") return "inactive";
  if ((HOSTED_TYPES as readonly string[]).includes(String((qr.content as { type?: string }).type ?? ""))) return "hosted";
  if (!qr.destination || !qr.shortCode || !parseDestination(qr.destination).ok) return "no_destination";
  if (!(await accessSubscription(db as Db, qr.userId, now))) return "no_plan";
  return null;
}

export type Applied =
  | { applied: false; why: "lease_lost" | "stale_revision" }
  | { applied: true; status: (typeof schema.linkMonitorStatus.enumValues)[number]; opened: string | null; closed: string | null };

/**
 * Writes one check's result, if this run still holds the monitor's lease and the code still has the destination that
 * was checked (a destination edit during the check makes it stale: nothing is written, no alert). In one transaction:
 * the check row, the new state, an incident opened or closed, and the alert emails queued.
 */
export async function applyCheck(db: Db, claim: Claim, result: ProbeResult): Promise<Applied> {
  return db.transaction(async (tx) => {
    const locked = await tx.execute(sql`
      select 1 from link_monitor where qr_code_id = ${claim.qrCodeId} and lease_token = ${claim.token} for update`);
    const m = locked.rowCount
      ? await tx.query.linkMonitor.findFirst({ where: eq(schema.linkMonitor.qrCodeId, claim.qrCodeId) })
      : undefined;
    if (!m) return { applied: false as const, why: "lease_lost" as const };
    const qr = await tx.query.qrCode.findFirst({ where: eq(schema.qrCode.id, claim.qrCodeId) });
    const release = { leaseToken: null, leaseUntil: null };
    if (!qr || qr.destinationRevision !== claim.revision || qr.destination !== claim.destination) {
      await tx.update(schema.linkMonitor).set(release).where(eq(schema.linkMonitor.qrCodeId, claim.qrCodeId));
      return { applied: false as const, why: "stale_revision" as const };
    }

    await tx.insert(schema.linkCheck).values({
      id: crypto.randomUUID(),
      qrCodeId: claim.qrCodeId,
      revision: claim.revision,
      outcome: result.outcome,
      httpStatus: result.httpStatus,
      reason: result.reason,
      durationMs: Math.round(result.durationMs),
    });
    await tx.execute(sql`
      delete from link_check where qr_code_id = ${claim.qrCodeId} and id not in (
        select id from link_check where qr_code_id = ${claim.qrCodeId} order by checked_at desc limit ${KEEP_CHECKS})`);

    const status = m.status;
    const failures = m.failures;
    const open = await tx.query.linkIncident.findFirst({
      where: and(eq(schema.linkIncident.qrCodeId, claim.qrCodeId), isNull(schema.linkIncident.closedAt)),
    });
    let opened: string | null = null;
    let closed: string | null = null;

    if (result.outcome === "ok") {
      if (open) {
        const reason = open.revision === claim.revision && open.destination === claim.destination ? "recovered" : "fixed";
        await tx
          .update(schema.linkIncident)
          .set({ closedAt: sql`now()`, closeReason: reason })
          .where(eq(schema.linkIncident.id, open.id));
        closed = open.id;
        await settleEmails(tx, open.id, reason === "recovered");
      }
      await tx
        .update(schema.linkMonitor)
        .set({
          ...release,
          status: "ok",
          failures: 0,
          failingSince: null,
          lastCheckedAt: sql`now()`,
          lastOutcome: "ok",
          nextCheckAt: minutes(CHECK_EVERY),
        })
        .where(eq(schema.linkMonitor.qrCodeId, claim.qrCodeId));
      return { applied: true as const, status: "ok" as const, opened, closed };
    }

    if (result.outcome === "fail") {
      const next = failures + 1;
      const since = m.failingSince;
      const down = next >= FAILURE_THRESHOLD;
      if (down && !open) {
        const id = crypto.randomUUID();
        // The partial unique index allows one open incident per code: a concurrent opener loses here, harmlessly.
        const inserted = await tx
          .insert(schema.linkIncident)
          .values({
            id,
            qrCodeId: claim.qrCodeId,
            revision: claim.revision,
            destination: claim.destination,
            reason: result.reason,
            httpStatus: result.httpStatus,
            failingSince: since ?? sql`now()`,
          })
          .onConflictDoNothing()
          .returning({ id: schema.linkIncident.id });
        if (inserted[0]) {
          opened = id;
          await tx
            .insert(schema.monitorEmail)
            .values({ id: crypto.randomUUID(), incidentId: id, kind: "down", idempotencyKey: `link-down:${id}` })
            .onConflictDoNothing();
        }
      }
      const newStatus = down ? ("down" as const) : ("failing" as const);
      await tx
        .update(schema.linkMonitor)
        .set({
          ...release,
          status: newStatus,
          failures: next,
          failingSince: since ?? sql`now()`,
          lastCheckedAt: sql`now()`,
          lastOutcome: "fail",
          nextCheckAt: minutes(down ? CHECK_EVERY : RECHECK_AFTER_FAILURE),
        })
        .where(eq(schema.linkMonitor.qrCodeId, claim.qrCodeId));
      return { applied: true as const, status: newStatus, opened, closed };
    }

    // Inconclusive: recorded, but the state and the failure streak stay as they were.
    await tx
      .update(schema.linkMonitor)
      .set({
        ...release,
        lastCheckedAt: sql`now()`,
        lastOutcome: "inconclusive",
        nextCheckAt: minutes(status === "failing" ? RECHECK_AFTER_FAILURE : CHECK_EVERY),
      })
      .where(eq(schema.linkMonitor.qrCodeId, claim.qrCodeId));
    return { applied: true as const, status, opened, closed };
  });
}

/**
 * The emails of a closing incident. A "down" email still unsent is cancelled (the link came back before we could tell
 * the owner, so there is nothing to report); a sent one gets its "works again" email when the link recovered.
 */
async function settleEmails(tx: Tx, incidentId: string, recovered: boolean) {
  const down = await tx.query.monitorEmail.findFirst({
    where: and(eq(schema.monitorEmail.incidentId, incidentId), eq(schema.monitorEmail.kind, "down")),
  });
  if (!down) return;
  if (down.status === "pending" || down.status === "failed") {
    await tx.update(schema.monitorEmail).set({ status: "cancelled" }).where(eq(schema.monitorEmail.id, down.id));
    return;
  }
  // "sending" may have reached the owner: treat it as sent, so they learn the link works again.
  if (recovered && (down.status === "sent" || down.status === "sending"))
    await tx
      .insert(schema.monitorEmail)
      .values({ id: crypto.randomUUID(), incidentId, kind: "recovered", idempotencyKey: `link-recovered:${incidentId}` })
      .onConflictDoNothing();
}

/** A claimed code that isn't monitored now: its open incident ends quietly, and it's looked at again later. */
export async function releaseIneligible(db: Db, claim: Claim): Promise<void> {
  await db.transaction(async (tx) => {
    const open = await tx.query.linkIncident.findFirst({
      where: and(eq(schema.linkIncident.qrCodeId, claim.qrCodeId), isNull(schema.linkIncident.closedAt)),
    });
    if (open) {
      await tx
        .update(schema.linkIncident)
        .set({ closedAt: sql`now()`, closeReason: "ended" })
        .where(eq(schema.linkIncident.id, open.id));
      await tx
        .update(schema.monitorEmail)
        .set({ status: "cancelled" })
        .where(and(eq(schema.monitorEmail.incidentId, open.id), inArray(schema.monitorEmail.status, ["pending", "failed"])));
    }
    await tx
      .update(schema.linkMonitor)
      .set({ leaseToken: null, leaseUntil: null, status: "pending", failures: 0, failingSince: null, nextCheckAt: minutes(CHECK_EVERY) })
      .where(and(eq(schema.linkMonitor.qrCodeId, claim.qrCodeId), eq(schema.linkMonitor.leaseToken, claim.token)));
  });
}

/* A destination change reschedules the monitor in the same transaction (server/qr/destination.ts changeDestination):
 * the new revision is checked on the next run and its streak starts over; an open incident stays open until that
 * check, and a success closes it as "fixed" (no email). */

export type EmailJob = typeof schema.monitorEmail.$inferSelect;

/** Claims due alert emails (pending, or "sending" whose lease ran out: a send that may or may not have gone out). */
export async function claimEmails(db: Db, limit: number): Promise<EmailJob[]> {
  const res = await db.execute<{ id: string }>(sql`
    with due as (
      select id from monitor_email
      where (status = 'pending' and next_attempt_at <= now()) or (status = 'sending' and lease_until < now())
      order by created_at limit ${limit} for update skip locked
    )
    update monitor_email e set status = 'sending', attempts = e.attempts + 1,
      lease_until = now() + make_interval(secs => ${EMAIL_LEASE_SECONDS})
    from due where e.id = due.id returning e.id`);
  const ids = res.rows.map((r) => r.id);
  return ids.length ? db.query.monitorEmail.findMany({ where: inArray(schema.monitorEmail.id, ids) }) : [];
}

/** What an alert email says: its incident, code and owner. Null when it shouldn't go out any more. */
export async function emailContext(db: Db, job: EmailJob) {
  const incident = await db.query.linkIncident.findFirst({ where: eq(schema.linkIncident.id, job.incidentId) });
  if (!incident) return null;
  // "down" only while the incident is open; "recovered" only once it closed as recovered.
  if (job.kind === "down" && incident.closedAt) return null;
  if (job.kind === "recovered" && incident.closeReason !== "recovered") return null;
  const qr = await db.query.qrCode.findFirst({ where: eq(schema.qrCode.id, incident.qrCodeId) });
  if (!qr || qr.deletedAt) return null;
  const owner = await db.query.user.findFirst({ where: eq(schema.user.id, qr.userId) });
  if (!owner) return null;
  const checks = await db.query.linkCheck.findMany({
    where: and(eq(schema.linkCheck.qrCodeId, qr.id), eq(schema.linkCheck.revision, incident.revision)),
    orderBy: [desc(schema.linkCheck.checkedAt)],
    limit: KEEP_CHECKS,
  });
  const failed = checks.filter((c) => c.outcome === "fail" && c.checkedAt >= incident.failingSince).length;
  return { incident, qr, owner, failed, lastOk: checks.find((c) => c.outcome === "ok") ?? null };
}

/** The send's outcome: delivered (provider id), skipped for good (cancelled), or to retry (failed or unknown). */
export async function finishEmail(
  db: Db,
  job: EmailJob,
  result: { kind: "sent"; providerId: string } | { kind: "cancelled" } | { kind: "retry"; error: string },
): Promise<void> {
  const e = schema.monitorEmail;
  if (result.kind === "sent") {
    await db
      .update(e)
      .set({ status: "sent", providerId: result.providerId, sentAt: sql`now()`, leaseUntil: null })
      .where(eq(e.id, job.id));
    return;
  }
  if (result.kind === "cancelled") {
    await db.update(e).set({ status: "cancelled", leaseUntil: null }).where(eq(e.id, job.id));
    return;
  }
  const gaveUp = job.attempts >= EMAIL_MAX_ATTEMPTS;
  await db
    .update(e)
    .set({
      status: gaveUp ? "failed" : "pending",
      lastError: result.error.slice(0, 120),
      leaseUntil: null,
      // 1, 2, 4, 8, 16 minutes: the same idempotency key every time, so a send that did go out isn't repeated.
      nextAttemptAt: sql`now() + make_interval(mins => ${2 ** Math.max(0, job.attempts - 1)})`,
    })
    .where(eq(e.id, job.id));
}

/** What the owner's screens show for their codes: state, last check, the open or recent incident and recent checks. */
export type MonitorView = {
  status: (typeof schema.linkMonitorStatus.enumValues)[number];
  failures: number;
  lastCheckedAt: string | null;
  lastOutcome: "ok" | "fail" | "inconclusive" | null;
  nextCheckAt: string;
  incident: {
    open: boolean;
    reason: string;
    httpStatus: number | null;
    failingSince: string;
    openedAt: string;
    closedAt: string | null;
    closeReason: string | null;
    emailed: boolean;
  } | null;
  checks: { at: string; outcome: "ok" | "fail" | "inconclusive"; httpStatus: number | null; reason: string; durationMs: number }[];
};

export async function monitorViews(db: Db, qrCodeIds: string[], options: { checks?: number } = {}): Promise<Map<string, MonitorView>> {
  const out = new Map<string, MonitorView>();
  if (!qrCodeIds.length) return out;
  const monitors = await db.query.linkMonitor.findMany({ where: inArray(schema.linkMonitor.qrCodeId, qrCodeIds) });
  const incidents = await db.query.linkIncident.findMany({
    where: and(
      inArray(schema.linkIncident.qrCodeId, qrCodeIds),
      or(
        isNull(schema.linkIncident.closedAt),
        sql`${schema.linkIncident.closedAt} > now() - make_interval(hours => ${RECENT_INCIDENT_HOURS})`,
      ),
    ),
    orderBy: [desc(schema.linkIncident.openedAt)],
  });
  const emails = incidents.length
    ? await db.query.monitorEmail.findMany({
        where: inArray(
          schema.monitorEmail.incidentId,
          incidents.map((i) => i.id),
        ),
      })
    : [];
  const checks = options.checks
    ? await db.query.linkCheck.findMany({
        where: inArray(schema.linkCheck.qrCodeId, qrCodeIds),
        orderBy: [desc(schema.linkCheck.checkedAt)],
      })
    : [];
  for (const m of monitors) {
    const inc = incidents.find((i) => i.qrCodeId === m.qrCodeId && (!i.closedAt || m.revision === i.revision || i.closeReason === "fixed"));
    out.set(m.qrCodeId, {
      status: m.status,
      failures: m.failures,
      lastCheckedAt: m.lastCheckedAt?.toISOString() ?? null,
      lastOutcome: m.lastOutcome,
      nextCheckAt: m.nextCheckAt.toISOString(),
      incident: inc
        ? {
            open: !inc.closedAt,
            reason: inc.reason,
            httpStatus: inc.httpStatus,
            failingSince: inc.failingSince.toISOString(),
            openedAt: inc.openedAt.toISOString(),
            closedAt: inc.closedAt?.toISOString() ?? null,
            closeReason: inc.closeReason,
            emailed: emails.some((e) => e.incidentId === inc.id && e.kind === "down" && (e.status === "sent" || e.status === "sending")),
          }
        : null,
      checks: checks
        .filter((c) => c.qrCodeId === m.qrCodeId && c.revision === m.revision)
        .slice(0, options.checks ?? 0)
        .map((c) => ({
          at: c.checkedAt.toISOString(),
          outcome: c.outcome,
          httpStatus: c.httpStatus,
          reason: c.reason,
          durationMs: c.durationMs,
        })),
    });
  }
  return out;
}
