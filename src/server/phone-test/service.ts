import "server-only";
import { composeLayout } from "@heyqr/qr-core";
import { readPrintSettings } from "@/entities/qr";
import { env } from "@/env";
import { db } from "../db";
import { newId } from "../db/ids";
import { reporterHash } from "../qr/hosted-public";
import { getLayoutWithQr } from "../qr/repository";
import { printPage, printPdf } from "../print/print";
import { samplePrint } from "../print/sample";
import { withEmbeddedImages } from "../qr/export";
import {
  latestAnswer,
  answerAttempt,
  attemptByToken,
  attemptForPreview,
  dbNow,
  deviceLabel,
  hashSecret,
  markScanned,
  newSecret,
  startAttempt,
  statusOf,
  type PhoneAnswer,
  type PhoneTestRow,
  type PhoneTestStatus,
} from "./attempts";
import { prepareOwnerTest, prepareSampleTest, testDestination, testLink, testLinkPrefix, type PreparedTest } from "./specimen";

/** What Print Preview shows when it opens (features/print-preview PhoneTestOffer). */
export type PhoneTestOfferData =
  | { available: true; destination: string; last: (PolledTest & { id: string }) | null }
  | { available: false; reason: "not_web" | "no_destination" | "hosted_unpublished" | "inactive" };

/** The owner's layout: whether its printed code can be checked on a phone, and the latest answered test of it. */
export async function ownerPhoneTestOffer(userId: string, layoutId: string): Promise<PhoneTestOfferData> {
  const record = await getLayoutWithQr(layoutId);
  if (!record || record.qrCode.userId !== userId) return { available: false, reason: "no_destination" };
  const destination = await testDestination(record.qrCode);
  if (!destination.ok) return { available: false, reason: destination.reason };
  const row = await latestAnswer(db, userId, layoutId);
  const last = row ? { ...polled(row, await dbNow(db), await changedSince(row)), id: row.id } : null;
  return { available: true, destination: destination.destination, last };
}

/** The public sample: its demo code opens the HeyQR home page. */
export const samplePhoneTestOffer = (): PhoneTestOfferData => ({
  available: true,
  destination: samplePrint(env.NEXT_PUBLIC_APP_URL).value,
  last: null,
});

/*
 * HEY-208: the phone test as the routes use it. The preview (owner signed in, or the public sample's guest) starts an
 * attempt and polls it with its key; the phone only ever uses the test token. Results are read back per attempt, so a
 * newer attempt is never confused with an older one.
 */

/** Quiet zone, in modules, on each side of every symbol the renderer draws (qr-core QUIET). */
const QUIET_MODULES = 4;
const mm = (um: number) => um / 1000;

/** What the preview needs to show and poll a new attempt. */
export type StartedTest = {
  id: string;
  key: string;
  token: string;
  testUrl: string;
  expiresAt: string;
  /** The layout drawn with the test link, at the printed code's density, for scanning on screen. */
  svg: string;
  specimen: SpecimenView;
};

/** The tested specimen and conditions, as the preview reports them. */
export type SpecimenView = {
  revision: string;
  finished: { width: number; height: number };
  qrMm: number;
  scale: number;
  testModules: number;
  printModules: number;
  moduleMm: number;
  destination: string;
  destinationKind: PhoneTestRow["destinationKind"];
};

export function specimenView(row: PhoneTestRow): SpecimenView {
  return {
    revision: row.revision,
    finished: { width: mm(row.finishedWidthUm), height: mm(row.finishedHeightUm) },
    qrMm: mm(row.qrUm),
    scale: row.settings.scale,
    testModules: row.testModules,
    printModules: row.printModules,
    moduleMm: Math.round((mm(row.qrUm) / (row.printModules + 2 * QUIET_MODULES)) * 100) / 100,
    destination: row.destination,
    destinationKind: row.destinationKind as PhoneTestRow["destinationKind"],
  };
}

export type StartError =
  "unauthorized" | "invalid" | "limited" | Exclude<Awaited<ReturnType<typeof prepareOwnerTest>>, { ok: true }>["error"];

export async function startTest(
  viewerId: string | null,
  body: { layoutId?: string; sample?: boolean; settings: Record<string, unknown> },
  address: string,
): Promise<{ ok: true; test: StartedTest } | { ok: false; error: StartError }> {
  let prepared: Awaited<ReturnType<typeof prepareOwnerTest>>;
  if (body.sample) prepared = await prepareSampleTest(body.settings, reporterHash(address, env.BETTER_AUTH_SECRET));
  else if (!viewerId) return { ok: false, error: "unauthorized" };
  else if (!body.layoutId) return { ok: false, error: "invalid" };
  else prepared = await prepareOwnerTest(viewerId, body.layoutId, body.settings);
  if (!prepared.ok) return prepared;
  const test = prepared.test;
  const link = testLink(test);
  const key = newSecret(32);
  const started = await startAttempt(
    db,
    { ...test.specimen, testModules: link.testModules },
    { id: newId(), tokenHash: hashSecret(link.token), pollHash: hashSecret(key) },
  );
  if (!started.ok) return started;
  const row = started.row;
  return {
    ok: true,
    test: {
      id: row.id,
      key,
      token: link.token,
      testUrl: link.value,
      expiresAt: row.expiresAt.toISOString(),
      svg: composeLayout(test.layout, link.value, { minVersion: link.minVersion }).svg,
      specimen: specimenView(row),
    },
  };
}

/** What the preview polls: the attempt's state, and whether the preview's source changed since it started. */
export type PolledTest = {
  status: PhoneTestStatus;
  device: string | null;
  problem: string | null;
  expiresAt: string;
  answeredAt: string | null;
  /** The saved layout or the code's destination changed after the attempt started (a size change is the preview's). */
  changed: { revision: boolean; destination: boolean };
  specimen: SpecimenView;
};

/** Whether the owner's layout revision or destination differs now from what the attempt is bound to. */
export async function changedSince(row: PhoneTestRow): Promise<PolledTest["changed"]> {
  if (row.sample || !row.layoutId) return { revision: false, destination: false };
  const record = await getLayoutWithQr(row.layoutId);
  if (!record) return { revision: true, destination: true };
  const dest = await testDestination(record.qrCode);
  return {
    revision: record.updatedAt.toISOString() !== row.revision,
    destination: !dest.ok || dest.destination !== row.destination,
  };
}

export async function pollTest(viewerId: string | null, id: string, key: string): Promise<PolledTest | null> {
  const row = await attemptForPreview(db, id, key, viewerId);
  if (!row) return null;
  const now = await dbNow(db);
  return polled(row, now, await changedSince(row));
}

export function polled(row: PhoneTestRow, now: Date, changed: PolledTest["changed"]): PolledTest {
  return {
    status: statusOf(row, now),
    device: row.device,
    problem: row.problem,
    expiresAt: row.expiresAt.toISOString(),
    answeredAt: row.answeredAt?.toISOString() ?? null,
    changed,
    specimen: specimenView(row),
  };
}

/**
 * The printable test proof (design "print a test proof at actual size"): Print Preview's page at the attempt's settings
 * with the attempt's test link in place of the printed value, at the printed code's density. sRGB, not stored, never a
 * Print Pack file: it only opens the test page, which says when it has expired. Refused once the layout changed.
 */
export async function testProof(
  viewerId: string | null,
  id: string,
  key: string,
  token: string,
): Promise<{ ok: true; body: Buffer } | { ok: false; error: "not_found" | "changed" | "expired" }> {
  const row = await attemptForPreview(db, id, key, viewerId);
  if (!row || row.tokenHash !== hashSecret(token)) return { ok: false, error: "not_found" };
  const now = await dbNow(db);
  if (statusOf(row, now) === "expired" || row.status === "superseded") return { ok: false, error: "expired" };
  let layout: PreparedTest["layout"];
  if (row.sample) layout = await withEmbeddedImages(samplePrint(env.NEXT_PUBLIC_APP_URL).layout);
  else {
    const record = row.layoutId ? await getLayoutWithQr(row.layoutId) : undefined;
    if (!record || record.updatedAt.toISOString() !== row.revision) return { ok: false, error: "changed" };
    layout = await withEmbeddedImages(record.design.layout);
  }
  const settings = readPrintSettings({ ...row.settings, profile: "srgb" }, layout);
  const minVersion = (row.printModules - 17) / 4;
  const page = printPage(
    layout,
    `${testLinkPrefix()}${token}`,
    settings,
    { layoutId: row.layoutId ?? "sample", revision: row.revision },
    { minVersion },
  );
  return { ok: true, body: await printPdf(layout, page, settings.bleed) };
}

/** The phone's view of a test link: what it tests and where the printed code leads. Reading it changes nothing. */
export type PhoneView = {
  status: PhoneTestStatus;
  destination: string;
  destinationKind: string;
  layoutName: string | null;
  finished: { width: number; height: number };
  sample: boolean;
  expiresAt: string;
};

export async function phoneView(token: string): Promise<PhoneView | null> {
  const row = await attemptByToken(db, token);
  if (!row) return null;
  const record = row.layoutId ? await getLayoutWithQr(row.layoutId) : undefined;
  return {
    status: statusOf(row, await dbNow(db)),
    destination: row.destination,
    destinationKind: row.destinationKind,
    layoutName: record?.name ?? null,
    finished: { width: mm(row.finishedWidthUm), height: mm(row.finishedHeightUm) },
    sample: row.sample,
    expiresAt: row.expiresAt.toISOString(),
  };
}

export type PhoneAction = { action: "seen" } | { action: "answer"; answer: PhoneAnswer };

/** The phone page's script requests: "seen" once it opened, then the person's answer. */
export async function phoneAction(token: string, action: PhoneAction, userAgent: string | null): Promise<PhoneTestStatus | null> {
  const device = deviceLabel(userAgent);
  if (action.action === "seen") return markScanned(db, token, device);
  const answered = await answerAttempt(db, token, action.answer, device);
  return answered?.status ?? null;
}
