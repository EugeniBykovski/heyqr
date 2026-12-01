import "server-only";
import { layoutSymbol, parseWebsiteUrl, payloadBytes, type Layout } from "@heyqr/qr-core";
import { isHostedContent } from "@/entities/qr/model/hosted";
import { printSizes, readPrintSettings, unsupportedProfile, type PrintSettings } from "@/entities/qr";
import { env } from "@/env";
import { resolveShortLink } from "../billing/access";
import { db } from "../db";
import { latestHostedVersion } from "../qr/hosted";
import { encodedValue, withEmbeddedImages } from "../qr/export";
import { parseDestination } from "../qr/destination";
import { getLayoutWithQr } from "../qr/repository";
import { availableProfiles } from "../print/profiles";
import { samplePrint } from "../print/sample";
import { newSecret, sizeTestToken, type PhoneTestSpecimen } from "./attempts";

/*
 * HEY-208: what a phone test tests, resolved on the server from the preview's own source: the owner's saved layout (the
 * same lookup and access as Print Preview, server/print/load.ts) or the public sample. The test code is the same layout
 * drawn by the production renderer with the test link instead of the printed value, at the printed code's QR version.
 */

/** Where the printed code leads, as the phone should see it; or why a phone can't check it. */
export type TestDestination =
  | { ok: true; destination: string; kind: PhoneTestSpecimen["destinationKind"] }
  | { ok: false; reason: "not_web" | "no_destination" | "hosted_unpublished" | "inactive" };

type QrRecord = NonNullable<Awaited<ReturnType<typeof getLayoutWithQr>>>["qrCode"];

/**
 * - Static: a website code's own address (other content, such as Wi-Fi or a contact, isn't a page a phone opens).
 * - Dynamic: its destination, checked like every destination change (parseDestination). Opened directly, never through
 *   the short link, so the test never counts as a scan.
 * - Hosted: its published page (/p/<code>), only while the short link would show it; a draft stays private.
 */
export async function testDestination(qr: QrRecord): Promise<TestDestination> {
  if (isHostedContent(qr.content)) {
    if (!qr.shortCode || !(await latestHostedVersion(db, qr.id))) return { ok: false, reason: "hosted_unpublished" };
    const answer = await resolveShortLink(db, qr.shortCode);
    if (answer.kind !== "hosted") return { ok: false, reason: "inactive" };
    return { ok: true, destination: new URL(`/p/${qr.shortCode}`, env.NEXT_PUBLIC_APP_URL).toString(), kind: "hosted" };
  }
  if (qr.model === "dynamic") {
    if (!qr.destination) return { ok: false, reason: "no_destination" };
    const parsed = parseDestination(qr.destination);
    return parsed.ok ? { ok: true, destination: parsed.url, kind: "dynamic" } : { ok: false, reason: "no_destination" };
  }
  if (qr.content.type !== "website") return { ok: false, reason: "not_web" };
  const parsed = parseWebsiteUrl(encodedValue(qr));
  return parsed.ok ? { ok: true, destination: parsed.url, kind: "website" } : { ok: false, reason: "not_web" };
}

/** The test link prefix: under the short-link base, like the printed Dynamic codes (/r/t/<token>). */
export const testLinkPrefix = () => `${env.NEXT_PUBLIC_SHORT_LINK_BASE.replace(/\/$/, "")}/t/`;

/** What the preview's phone test is bound to, before the attempt exists. */
export type PreparedTest = {
  layout: Layout;
  settings: PrintSettings;
  printValue: string;
  revision: string;
  name: string;
  layoutName: string;
  specimen: Omit<PhoneTestSpecimen, "testModules" | "clientHash"> & { clientHash: string | null };
};

type PrepareError = "not_found" | "not_print" | "unsupported_profile" | "too_long" | TestDestinationError;
type TestDestinationError = Extract<TestDestination, { ok: false }>["reason"];

const um = (mm: number) => Math.round(mm * 1000);

function bind(
  layout: Layout,
  settings: PrintSettings,
  printValue: string,
): Pick<PhoneTestSpecimen, "finishedUm" | "qrUm" | "printModules" | "ecl" | "settings"> | null {
  let symbol;
  try {
    symbol = layoutSymbol(layout, printValue);
  } catch {
    return null;
  }
  const sizes = printSizes(layout, settings);
  return {
    settings: { scale: settings.scale, bleed: settings.bleed, cropMarks: settings.cropMarks, profile: settings.profile },
    finishedUm: { width: um(sizes.finished.width), height: um(sizes.finished.height) },
    qrUm: um(sizes.qr),
    printModules: symbol.modules,
    ecl: symbol.ecl,
  };
}

/** The owner's saved layout (Print Preview's access: the signed-in owner, a print layout in mm). */
export async function prepareOwnerTest(
  userId: string,
  layoutId: string,
  raw: Record<string, unknown>,
): Promise<{ ok: true; test: PreparedTest } | { ok: false; error: PrepareError }> {
  const record = await getLayoutWithQr(layoutId);
  if (!record || record.qrCode.userId !== userId) return { ok: false, error: "not_found" };
  const base = record.design.layout;
  if (base.unit !== "mm") return { ok: false, error: "not_print" };
  if (unsupportedProfile(raw, availableProfiles())) return { ok: false, error: "unsupported_profile" };
  const destination = await testDestination(record.qrCode);
  if (!destination.ok) return { ok: false, error: destination.reason };
  const settings = readPrintSettings(raw, base);
  const layout = await withEmbeddedImages(base);
  const printValue = encodedValue(record.qrCode);
  const bound = bind(layout, settings, printValue);
  if (!bound) return { ok: false, error: "too_long" };
  const revision = record.updatedAt.toISOString();
  return {
    ok: true,
    test: {
      layout,
      settings,
      printValue,
      revision,
      name: record.qrCode.name,
      layoutName: record.name,
      specimen: {
        ...bound,
        userId,
        qrCodeId: record.qrCode.id,
        layoutId,
        sample: false,
        clientHash: null,
        revision,
        destination: destination.destination,
        destinationKind: destination.kind,
      },
    },
  };
}

/** The public sample (Print Preview's signed-out view): the demo code, which opens the HeyQR home page. */
export async function prepareSampleTest(
  raw: Record<string, unknown>,
  clientHash: string,
): Promise<{ ok: true; test: PreparedTest } | { ok: false; error: PrepareError }> {
  if (unsupportedProfile(raw, availableProfiles())) return { ok: false, error: "unsupported_profile" };
  const sample = samplePrint(env.NEXT_PUBLIC_APP_URL);
  const settings = readPrintSettings(raw, sample.layout);
  const layout = await withEmbeddedImages(sample.layout);
  const bound = bind(layout, settings, sample.value);
  if (!bound) return { ok: false, error: "too_long" };
  return {
    ok: true,
    test: {
      layout,
      settings,
      printValue: sample.value,
      revision: "v1",
      name: "sample",
      layoutName: "sample",
      specimen: {
        ...bound,
        userId: null,
        qrCodeId: null,
        layoutId: null,
        sample: true,
        clientHash,
        revision: "v1",
        destination: sample.value,
        destinationKind: "sample",
      },
    },
  };
}

/**
 * The test link and the symbol it is drawn with: a token sized to fit the printed code's QR version, then drawn at that
 * version (minVersion), so module count and module size match the print. Only when the shortest token doesn't fit is
 * the test symbol larger (denser) than the printed one; testModules says so.
 */
export function testLink(test: PreparedTest): { token: string; value: string; minVersion: number; testModules: number } {
  const printed = layoutSymbol(test.layout, test.printValue);
  const prefix = testLinkPrefix();
  const token = newSecret(sizeTestToken(payloadBytes(prefix), printed.capacityBytes));
  const value = `${prefix}${token}`;
  const symbol = layoutSymbol(test.layout, value, printed.version);
  return { token, value, minVersion: printed.version, testModules: symbol.modules };
}
