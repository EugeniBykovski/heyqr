import "server-only";
import type { Layout } from "@heyqr/qr-core";
import { getTranslations } from "next-intl/server";
import { env } from "@/env";
import {
  DEFAULT_KIT_BRAND,
  KIT_BLEED_MM,
  KIT_PIECES,
  kitContrast,
  kitDesigns,
  type KitBrand,
  type KitCaptions,
  type KitPiece,
} from "@/entities/cafe-kit";
import type { EditorDesign } from "@/entities/qr";
import { DEFAULT_PRINT_SETTINGS, isHostedContent } from "@/entities/qr";
import { printSizes } from "@/entities/qr/model/print";
import { readHostedContent, type HostedContent } from "@/entities/qr/model/hosted";
import { routing } from "@/i18n/routing";
import { priceSheet, type Currency } from "@/shared/config/catalog";
import { shortLinkUrl } from "@/shared/lib/short-link";
import { accountUsage, activateDynamicCode, applyPrintPackAllowance, unlockStatic } from "../billing/allowances";
import { createCheckout, createPrintPackCheckout } from "../billing/checkout";
import { activeSubscription, canDownload, scheduleAccessFor, userTrial } from "../billing/entitlements";
import { activateTrialCode, startTrial, trialCode } from "../billing/trial";
import { db } from "../db";
import { newId, newShortCode } from "../db/ids";
import { latestAnswer } from "../phone-test/attempts";
import { changedSince } from "../phone-test/service";
import { testDestination } from "../phone-test/specimen";
import { encodedValue } from "../qr/export";
import { hostedStatus, publishHosted } from "../qr/hosted";
import { hostedContentFor, logosFor } from "../qr/logos-for";
import { getQrCode } from "../qr/repository";
import { checkoutStep, kitCheckoutPlan, type KitAccount, type KitCheckoutPlan } from "./checkout-plan";
import { kitOf, reachStep, saveKitBrand, saveKitMenu, startLinkKit, startMenuKit, type KitRow, type PieceDesigns } from "./kit";

/*
 * HEY-211 Café Kit, as the pages and actions use it. Every rule is an existing one: the code is saved, activated,
 * unlocked and sold by the same functions as the editor, Export and Print Preview; only the order of the steps and the
 * kit's own return address are new.
 */

type User = { id: string; email: string; name: string };

const localeOf = (locale: string) => routing.locales.find((l) => l === locale) ?? routing.defaultLocale;

/** The printed words and the layout names, in the owner's language and in English (the caption font fallback). */
export async function kitWords(locale: string) {
  const [t, en] = await Promise.all([
    getTranslations({ locale: localeOf(locale), namespace: "cafeKit" }),
    getTranslations({ locale: routing.defaultLocale, namespace: "cafeKit" }),
  ]);
  const captions = (tr: typeof t): KitCaptions => ({
    tableTent: tr("captions.tableTent", { venue: "{venue}" }),
    windowSticker: tr("captions.windowSticker"),
    counterCard: tr("captions.counterCard", { venue: "{venue}" }),
  });
  const names = Object.fromEntries(KIT_PIECES.map((p) => [p, t(`pieces.${p}.name`)])) as Record<KitPiece, string>;
  return { captions: captions(t), fallback: captions(en), names };
}

async function designsFor(locale: string, brand: KitBrand, venue: string, model: EditorDesign["model"]): Promise<PieceDesigns> {
  const words = await kitWords(locale);
  return kitDesigns({ brand, venue, captions: words.captions, fallback: words.fallback, model });
}

/** "I already have a menu link" → Continue. */
export async function startLink(user: User, input: { url: string; venue: string; startKey: string }, locale: string) {
  const venue = input.venue.trim().slice(0, 60);
  const [designs, words] = await Promise.all([designsFor(locale, DEFAULT_KIT_BRAND, venue, "dynamic"), kitWords(locale)]);
  return startLinkKit(
    db,
    user.id,
    { url: input.url, venue, startKey: input.startKey, designs, names: words.names },
    { newId },
    logosFor(user.id),
  );
}

/** "I want to create a menu in HeyQR" → Open the menu builder. */
export const startMenu = (user: User, startKey: string) => startMenuKit(db, user.id, startKey, { newId });

export type PublishMenuResult =
  | { ok: true; state: "published" | "saved"; shortLink: string | null }
  | { ok: false; error: "not_found" | "invalid" | "draft_limit" | "not_menu"; errors?: unknown };

/**
 * "Publish menu and return" (design HEY-211 · 8–9, Handoff · Entitlements §2): the menu is saved as the kit's code
 * and published the way every hosted page goes live: already live → a new published version; a plan with a free slot →
 * the code goes live and its page is published (activateDynamicCode); the running trial with its slot free → the same
 * on the trial. Without a plan it stays saved: publishing needs an active Dynamic plan, which the kit's checkout offers.
 */
export async function publishMenu(
  user: User,
  kitId: string,
  input: { name: string; content: unknown },
  locale: string,
): Promise<PublishMenuResult> {
  const content = readHostedContent(input.content);
  if (!content || content.type !== "menu") return { ok: false, error: "invalid" };
  const name = (input.name.trim() || content.name.trim() || (await kitWords(locale)).names.tableTent).slice(0, 80);
  const kit = await kitOf(db, user.id, kitId);
  if (!kit) return { ok: false, error: "not_found" };
  const [designs, words] = await Promise.all([designsFor(locale, DEFAULT_KIT_BRAND, content.name.trim(), "dynamic"), kitWords(locale)]);
  const saved = await saveKitMenu(
    db,
    user.id,
    kitId,
    { name, content: content as HostedContent, designs, names: words.names },
    { record: logosFor(user.id), content: hostedContentFor(user.id) },
  );
  if (!saved.ok) return saved;
  const qr = await getQrCode(user.id, saved.qrCodeId);
  if (!qr) return { ok: false, error: "not_found" };
  const link = (code: string | null) => (code ? shortLinkUrl(env.NEXT_PUBLIC_SHORT_LINK_BASE, code) : null);
  const phase = await userTrial(user.id);
  const trialLive = qr.isTrial && (phase.state === "active" || phase.state === "ending");
  if (qr.status === "active" && qr.shortCode && (!qr.isTrial || trialLive)) {
    const published = await publishHosted(db, user.id, qr.id, new Date(), scheduleAccessFor(user.id));
    if (!published.ok) return { ok: false, error: "invalid", errors: "errors" in published ? published.errors : undefined };
    return { ok: true, state: "published", shortLink: link(qr.shortCode) };
  }
  const usage = await accountUsage(db, user.id);
  if (usage.plan && usage.dynamic.used < usage.dynamic.limit) {
    const live = await activateDynamicCode(db, user.id, qr.id, newShortCode);
    if (live.ok) return { ok: true, state: "published", shortLink: link(live.shortCode) };
  } else if (!usage.plan && (phase.state === "active" || phase.state === "ending")) {
    const test = await trialCode(db, user.id);
    if (!test || test.id === qr.id) {
      const live = await activateTrialCode(db, user.id, qr.id, newShortCode);
      if (live.ok) return { ok: true, state: "published", shortLink: link(live.shortCode) };
    }
  }
  return { ok: true, state: "saved", shortLink: null };
}

/** The brand as the kit's first layout carries it (the three pieces always share it). */
function brandOf(design: EditorDesign | undefined): KitBrand {
  if (!design) return DEFAULT_KIT_BRAND;
  return {
    ink: design.fg,
    paper: design.preset === "frame" ? (design.frameTextColor ?? DEFAULT_KIT_BRAND.paper) : design.bg,
    logo: design.logo,
  };
}

const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);

/** "Logo and colors" → Preview the kit. The code needs 3:1 contrast; the logo follows the upload rules. */
export async function saveBrand(user: User, kit: KitRow, brand: { ink: unknown; paper: unknown; logo: unknown }, locale: string) {
  if (!kit.qrCodeId || !isHex(brand.ink) || !isHex(brand.paper)) return { ok: false as const, error: "invalid" as const };
  if (!kitContrast({ ink: brand.ink, paper: brand.paper }).ok) return { ok: false as const, error: "contrast" as const };
  const logo = brand.logo as { kind?: unknown; href?: unknown } | null;
  const center: KitBrand["logo"] =
    logo?.kind === "image" && typeof logo.href === "string" && logo.href.length < 14_000_000
      ? { kind: "image", href: logo.href }
      : { kind: "none" };
  const qr = await getQrCode(user.id, kit.qrCodeId);
  if (!qr) return { ok: false as const, error: "not_found" as const };
  const venue = isHostedContent(qr.content) && qr.content.type === "menu" ? qr.content.name : qr.name;
  const designs = await designsFor(locale, { ink: brand.ink, paper: brand.paper, logo: center }, venue, qr.model);
  const saved = await saveKitBrand(db, user.id, kit, designs, (code) => encodedValue(code), logosFor(user.id));
  if (saved.ok) await reachStep(db, user.id, kit.id, "preview");
  return saved;
}

export type KitTest =
  { state: "none" } | { state: "unavailable"; reason: string } | { state: "passed" | "problem"; outdated: boolean; at: string | null };

export type KitPieceView = {
  piece: KitPiece;
  layoutId: string;
  name: string;
  layout: Layout;
  finished: { width: number; height: number };
  withBleed: { width: number; height: number };
  qrMm: number;
  test: KitTest;
};

/** One phone test per piece: its own layout, at its finished size, for the current destination (HEY-208 binding). */
async function pieceTest(
  userId: string,
  layoutId: string,
  finished: { width: number; height: number },
  destinationOk: boolean,
  reason: string,
): Promise<KitTest> {
  if (!destinationOk) return { state: "unavailable", reason };
  const row = await latestAnswer(db, userId, layoutId);
  if (!row || (row.status !== "passed" && row.status !== "problem")) return { state: "none" };
  const changed = await changedSince(row);
  const sizeChanged =
    Math.abs(row.finishedWidthUm - Math.round(finished.width * 1000)) > 100 ||
    Math.abs(row.finishedHeightUm - Math.round(finished.height * 1000)) > 100;
  return { state: row.status, outdated: changed.revision || changed.destination || sizeChanged, at: row.answeredAt?.toISOString() ?? null };
}

/** Everything a kit page shows: the kit, its code and pieces, each piece's size and phone test, the brand. */
export async function loadKit(userId: string, kitId: string) {
  const kit = await kitOf(db, userId, kitId);
  if (!kit) return null;
  const qr = kit.qrCodeId ? await getQrCode(userId, kit.qrCodeId) : undefined;
  if (!qr) return { kit, qr: null, pieces: [], brand: DEFAULT_KIT_BRAND, hosted: null, destination: null };
  const destination = await testDestination(qr);
  const pieces: KitPieceView[] = [];
  for (const [i, piece] of KIT_PIECES.entries()) {
    const l = qr.layouts[i];
    if (!l) continue;
    const sizes = printSizes(l.design.layout, DEFAULT_PRINT_SETTINGS);
    const b = KIT_BLEED_MM * 2;
    pieces.push({
      piece,
      layoutId: l.id,
      name: l.name,
      layout: l.design.layout,
      finished: sizes.finished,
      withBleed: { width: Math.round((sizes.finished.width + b) * 10) / 10, height: Math.round((sizes.finished.height + b) * 10) / 10 },
      qrMm: sizes.qr,
      test: await pieceTest(userId, l.id, sizes.finished, destination.ok, destination.ok ? "" : destination.reason),
    });
  }
  const editor = qr.layouts[0]?.design.editor as EditorDesign | undefined;
  const hosted = isHostedContent(qr.content) ? await hostedStatus(db, qr) : null;
  return { kit, qr, pieces, brand: brandOf(editor), hosted, destination: destination.ok ? destination.destination : null };
}

export type LoadedKit = NonNullable<Awaited<ReturnType<typeof loadKit>>>;

/** The account side of the checkout plan: the same usage, trial and entitlement Export reads. */
async function accountFor(userId: string, qr: NonNullable<LoadedKit["qr"]>): Promise<KitAccount> {
  const [usage, phase, test, entitled, subscribed] = await Promise.all([
    accountUsage(db, userId),
    userTrial(userId),
    trialCode(db, userId),
    canDownload(userId, qr),
    activeSubscription(userId),
  ]);
  const running = phase.state === "active" || phase.state === "ending";
  const trial: KitAccount["trial"] =
    usage.plan || subscribed
      ? "none"
      : phase.state === "none" && phase.eligible
        ? "start"
        : running && (!test || test.id === qr.id)
          ? "use"
          : "none";
  return {
    entitled,
    plan: usage.plan ? { id: usage.plan.id, dynamic: usage.dynamic, packs: usage.packs, unlocks: usage.unlocks } : null,
    credits: usage.credits,
    trial,
    trialCoversCode: running && qr.isTrial,
  };
}

export async function kitPlan(userId: string, qr: NonNullable<LoadedKit["qr"]>, currency: Currency, option: "plan" | "trial" = "plan") {
  const sheet = priceSheet(currency);
  const account = await accountFor(userId, qr);
  const plan = kitCheckoutPlan(
    qr,
    account,
    { single: sheet.single ?? 0, printPack: sheet.printPack ?? 0, starter: sheet.starter ?? 0 },
    option,
  );
  return { plan, account };
}

export type KitCheckoutResult =
  | { ok: true; next: "done" }
  | { ok: true; next: "stripe"; url: string }
  | { ok: false; error: "not_found" | "limit" | "owned" | "processing" | "has_plan" | "failed" };

/**
 * Where Stripe returns: the kit's done page on success, its review on cancel (the URL names the outcome); a seasonal
 * reprint's checkout returns to the seasonal page either way (HEY-218).
 */
const kitReturnUrl = (locale: string, kitId: string, then?: "seasonal") =>
  `${env.NEXT_PUBLIC_APP_URL}/${localeOf(locale)}/cafe-kit/${kitId}/checkout${then ? `?then=${then}` : ""}`;

/**
 * "Continue to checkout" / "Confirm and export": runs the plan's steps in order. Steps inside HeyQR (activate, trial,
 * unlock, included Print Pack) are each safe to repeat; the plan is decided again on every call, so a retry after a
 * finished step goes straight to the next one, and an owned kit never reaches Stripe again.
 */
export async function checkoutKit(
  user: User,
  kitId: string,
  option: "plan" | "trial",
  currency: Currency,
  locale: string,
  then?: "seasonal",
): Promise<KitCheckoutResult> {
  const loaded = await loadKit(user.id, kitId);
  const qr = loaded?.qr;
  const tent = loaded?.pieces[0];
  if (!loaded || !qr || !tent) return { ok: false, error: "not_found" };
  let { plan } = await kitPlan(user.id, qr, currency, option);
  for (let round = 0; round < 4; round++) {
    if (plan.kind === "owned") {
      await reachStep(db, user.id, kitId, "done");
      return { ok: true, next: "done" };
    }
    if (plan.kind === "blocked") return { ok: false, error: "limit" };
    const stripeStep = checkoutStep(plan.actions);
    for (const action of plan.actions) {
      if (action === "activate") {
        const r = await activateDynamicCode(db, user.id, qr.id, newShortCode);
        if (!r.ok) return { ok: false, error: r.error === "limit" ? "limit" : "failed" };
      } else if (action === "trial") {
        const started = await startTrial(db, user.id, false);
        if (!started.ok && started.error !== "already_used") return { ok: false, error: "has_plan" };
        const r = await activateTrialCode(db, user.id, qr.id, newShortCode);
        if (!r.ok) return { ok: false, error: "failed" };
      } else if (action === "unlock_plan" || action === "unlock_credit") {
        const r = await unlockStatic(db, user.id, qr.id, action === "unlock_plan" ? "plan" : "credit");
        if (!r.ok && r.error !== "owned") return { ok: false, error: "failed" };
      } else if (action === "pack_allowance") {
        const r = await applyPrintPackAllowance(db, user.id, qr.id);
        if (!r.ok && r.error !== "owned") return { ok: false, error: "failed" };
      }
    }
    if (stripeStep) {
      await reachStep(db, user.id, kitId, "review");
      const returnUrl = kitReturnUrl(locale, kitId, then);
      if (stripeStep === "checkout_pack") {
        const url = await createPrintPackCheckout({
          user,
          currency,
          qrCodeId: qr.id,
          layoutId: tent.layoutId,
          settings: "",
          locale: localeOf(locale),
          returnUrl,
        });
        return { ok: true, next: "stripe", url };
      }
      const r = await createCheckout({
        user,
        currency,
        qrCodeId: qr.id,
        layoutId: tent.layoutId,
        format: "pdf",
        locale: localeOf(locale),
        printPack: true,
        returnUrl,
      });
      return "url" in r ? { ok: true, next: "stripe", url: r.url } : { ok: false, error: r.error === "not_found" ? "not_found" : r.error };
    }
    // Every step ran inside HeyQR: decide again (the kit should now be owned).
    const fresh = await getQrCode(user.id, qr.id);
    if (!fresh) return { ok: false, error: "not_found" };
    plan = (await kitPlan(user.id, fresh, currency, option)).plan;
  }
  return { ok: false, error: "failed" };
}

export type { KitCheckoutPlan };
