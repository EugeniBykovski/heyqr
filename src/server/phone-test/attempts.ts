import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "../db/schema";

/*
 * HEY-208 "Test on your phone": the attempts behind Print Preview's phone test. Plain module (no "server-only", no env)
 * so the PostgreSQL tests run it. The phone holds an opaque test token (in the test QR code), the preview that started
 * the attempt holds a poll key; only their SHA-256 hashes are stored. Every state change is one conditional UPDATE on
 * the database's clock, so repeats and races settle on the first answer and nothing changes after expiry.
 */
type Db = NodePgDatabase<typeof schema>;
export type PhoneTestRow = typeof schema.phoneTest.$inferSelect;

/** Design HEY-208 · 2: a test code works for 10 minutes. */
export const PHONE_TEST_TTL_SECONDS = 600;
/** At most this many attempts per layout (owner) or per guest address (public sample) in ATTEMPT_WINDOW_SECONDS. */
export const MAX_ATTEMPTS = 20;
export const ATTEMPT_WINDOW_SECONDS = 3600;

/**
 * Test token length, in base64url characters (6 random bits each). It is sized to fit the printed code's QR version so
 * the test symbol has the same modules (sizeTestToken); never shorter than `min` (48 bits for a link that expires in 10
 * minutes and only shows where a printed code leads), and `fallback` when even that doesn't fit.
 */
export const TOKEN_LENGTH = { min: 8, max: 16, fallback: 12 } as const;

export const hashSecret = (secret: string) => createHash("sha256").update(secret).digest("hex");

/** A random base64url string of exactly `length` characters. */
export const newSecret = (length: number) =>
  randomBytes(Math.ceil((length * 3) / 4) + 1)
    .toString("base64url")
    .slice(0, length);

/**
 * The token length that keeps `prefix + token` within `capacityBytes` (the printed code's version at its error
 * correction level), between TOKEN_LENGTH.min and .max; TOKEN_LENGTH.fallback when the minimum doesn't fit.
 */
export function sizeTestToken(prefixBytes: number, capacityBytes: number): number {
  const room = capacityBytes - prefixBytes;
  if (room < TOKEN_LENGTH.min) return TOKEN_LENGTH.fallback;
  return Math.min(TOKEN_LENGTH.max, room);
}

/** "iPhone · Safari", from the phone's user agent; null when neither part is recognized. Names, not translated. */
export function deviceLabel(userAgent: string | null | undefined): string | null {
  const ua = userAgent ?? "";
  const device = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /CrOS/.test(ua)
          ? "Chromebook"
          : /Macintosh/.test(ua)
            ? "Mac"
            : /Windows/.test(ua)
              ? "Windows"
              : /Linux/.test(ua)
                ? "Linux"
                : null;
  const browser = /SamsungBrowser/.test(ua)
    ? "Samsung Internet"
    : /EdgiOS|EdgA|Edg\//.test(ua)
      ? "Edge"
      : /FxiOS|Firefox\//.test(ua)
        ? "Firefox"
        : /CriOS|Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua) && /Version\//.test(ua)
            ? "Safari"
            : null;
  const parts = [device, browser].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/** What the preview shows: the stored state, with expiry applied (a waiting or scanned attempt past its time). */
export type PhoneTestStatus = "waiting" | "scanned" | "passed" | "problem" | "expired" | "superseded";

export function statusOf(row: Pick<PhoneTestRow, "status" | "expiresAt">, now: Date = new Date()): PhoneTestStatus {
  if ((row.status === "waiting" || row.status === "scanned") && row.expiresAt.getTime() <= now.getTime()) return "expired";
  return row.status;
}

/** What an attempt is bound to, resolved by the caller from the layout (owner) or the public sample. */
export type PhoneTestSpecimen = {
  userId: string | null;
  qrCodeId: string | null;
  layoutId: string | null;
  sample: boolean;
  clientHash: string | null;
  revision: string;
  settings: { scale: number; bleed: number; cropMarks: boolean; profile: string };
  finishedUm: { width: number; height: number };
  qrUm: number;
  testModules: number;
  printModules: number;
  ecl: string;
  destination: string;
  destinationKind: "website" | "dynamic" | "hosted" | "sample";
};

const pending = inArray(schema.phoneTest.status, ["waiting", "scanned"]);

/** Attempts of the same preview (the owner's layout, or the guest's sample), for the cap and for superseding. */
function samePreview(specimen: Pick<PhoneTestSpecimen, "userId" | "layoutId" | "sample" | "clientHash">) {
  const t = schema.phoneTest;
  if (specimen.sample)
    return specimen.clientHash
      ? and(eq(t.sample, true), eq(t.clientHash, specimen.clientHash))
      : and(eq(t.sample, true), isNull(t.clientHash));
  return and(eq(t.userId, specimen.userId ?? ""), eq(t.layoutId, specimen.layoutId ?? ""));
}

/**
 * A new attempt for this preview. Earlier attempts of the same preview that are still waiting are superseded in the
 * same transaction, so a late scan or confirmation of an old test code can never mark this one (or anything) passed.
 * Refused ("limited") past MAX_ATTEMPTS in the window.
 */
export async function startAttempt(
  db: Db,
  specimen: PhoneTestSpecimen,
  secrets: { id: string; tokenHash: string; pollHash: string },
): Promise<{ ok: true; row: PhoneTestRow } | { ok: false; error: "limited" }> {
  const t = schema.phoneTest;
  return db.transaction(async (tx) => {
    const [count] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(t)
      .where(and(samePreview(specimen), gt(t.createdAt, sql`now() - make_interval(secs => ${ATTEMPT_WINDOW_SECONDS})`)));
    if ((count?.n ?? 0) >= MAX_ATTEMPTS) return { ok: false as const, error: "limited" as const };
    await tx
      .update(t)
      .set({ status: "superseded" })
      .where(and(samePreview(specimen), pending));
    const [row] = await tx
      .insert(t)
      .values({
        id: secrets.id,
        tokenHash: secrets.tokenHash,
        pollHash: secrets.pollHash,
        userId: specimen.userId,
        qrCodeId: specimen.qrCodeId,
        layoutId: specimen.layoutId,
        sample: specimen.sample,
        clientHash: specimen.clientHash,
        revision: specimen.revision,
        settings: specimen.settings,
        finishedWidthUm: specimen.finishedUm.width,
        finishedHeightUm: specimen.finishedUm.height,
        qrUm: specimen.qrUm,
        testModules: specimen.testModules,
        printModules: specimen.printModules,
        ecl: specimen.ecl,
        destination: specimen.destination,
        destinationKind: specimen.destinationKind,
        expiresAt: sql`now() + make_interval(secs => ${PHONE_TEST_TTL_SECONDS})`,
      })
      .returning();
    if (!row) throw new Error("phone test not stored");
    return { ok: true as const, row };
  });
}

/**
 * The attempt a preview polls: the poll key must match, and an owner's attempt is only answered to its owner signed in
 * (the same access as the Print Preview it came from). A public sample attempt needs the key alone.
 */
export async function attemptForPreview(db: Db, id: string, pollKey: string, viewerId: string | null): Promise<PhoneTestRow | null> {
  if (!id || !pollKey) return null;
  const row = await db.query.phoneTest.findFirst({ where: eq(schema.phoneTest.id, id) });
  if (!row || row.pollHash !== hashSecret(pollKey)) return null;
  if (row.userId !== null && row.userId !== viewerId) return null;
  return row;
}

export async function attemptByToken(db: Db, token: string): Promise<PhoneTestRow | null> {
  if (!token || token.length > 64) return null;
  return (await db.query.phoneTest.findFirst({ where: eq(schema.phoneTest.tokenHash, hashSecret(token)) })) ?? null;
}

/**
 * The phone's test page reported that it opened (a script request from the page, never the page's own GET, so a link
 * preview or a scanner prefetch can't move the state). Waiting → scanned, once; the device is the first one recorded.
 */
export async function markScanned(db: Db, token: string, device: string | null): Promise<PhoneTestStatus | null> {
  const t = schema.phoneTest;
  const tokenHash = hashSecret(token);
  await db
    .update(t)
    .set({ status: "scanned", device, scannedAt: sql`now()` })
    .where(and(eq(t.tokenHash, tokenHash), eq(t.status, "waiting"), gt(t.expiresAt, sql`now()`)));
  const row = await attemptByToken(db, token);
  return row ? statusOf(row, await dbNow(db)) : null;
}

export type PhoneAnswer = { result: "passed" } | { result: "problem"; problem: "hard_scan" | "wrong_page" };

/**
 * The person's explicit answer on the phone (a POST from its buttons). Only a waiting or scanned attempt that hasn't
 * expired takes it; the first answer is kept, so a repeated or double-tapped answer changes nothing and reports the
 * stored result. A superseded or expired attempt keeps that state.
 */
export async function answerAttempt(
  db: Db,
  token: string,
  answer: PhoneAnswer,
  device: string | null,
): Promise<{ status: PhoneTestStatus; applied: boolean } | null> {
  const t = schema.phoneTest;
  const tokenHash = hashSecret(token);
  const updated = await db
    .update(t)
    .set({
      status: answer.result,
      problem: answer.result === "problem" ? answer.problem : null,
      answeredAt: sql`now()`,
      scannedAt: sql`coalesce(${t.scannedAt}, now())`,
      device: sql`coalesce(${t.device}, ${device})`,
    })
    .where(and(eq(t.tokenHash, tokenHash), pending, gt(t.expiresAt, sql`now()`)))
    .returning({ id: t.id });
  const row = await attemptByToken(db, token);
  if (!row) return null;
  return { status: statusOf(row, await dbNow(db)), applied: updated.length > 0 };
}

/** The owner's latest answered attempt for a layout (passed or problem), shown when Print Preview opens. */
export async function latestAnswer(db: Db, userId: string, layoutId: string): Promise<PhoneTestRow | null> {
  const t = schema.phoneTest;
  return (
    (await db.query.phoneTest.findFirst({
      where: and(eq(t.userId, userId), eq(t.layoutId, layoutId), inArray(t.status, ["passed", "problem"])),
      orderBy: [desc(t.answeredAt)],
    })) ?? null
  );
}

/** The database's clock, which decides expiry everywhere else in this module. */
export async function dbNow(db: Db): Promise<Date> {
  const res = await db.execute<{ now: string | Date }>(sql`select now() as now`);
  const v = res.rows[0]?.now;
  return v instanceof Date ? v : new Date(String(v));
}
