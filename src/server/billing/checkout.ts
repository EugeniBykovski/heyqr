import "server-only";
import { createHash } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import type Stripe from "stripe";
import { env } from "@/env";
import { exportCheckoutOffers, pricePoint, type Currency, type Offer, type PlanId } from "@/shared/config/catalog";
import { db, schema } from "../db";
import type { PurchaseItem, PurchaseLine } from "../db/schema";
import { newId } from "../db/ids";
import { priceMatches, stripePriceFor } from "./catalog";
import { currentPlan } from "./allowances";
import { bindStripeCustomer } from "./customer";
import { reportFailure } from "../monitoring";
import { step } from "../monitoring-step";
import { awaitingFulfillment, singleQrCheckout, type CheckoutPort } from "./single-order";
import { stripe } from "./stripe";

/**
 * HEY-132: the account's one Stripe Customer, from the database (a session's copy may predate the binding). The first
 * one is created once per account, under its row lock and with an account-scoped idempotency key (bindStripeCustomer).
 */
export function customerFor(user: { id: string }) {
  return step("checkout.customer", () =>
    bindStripeCustomer(db, user.id, (params, idempotencyKey) => stripe().customers.create(params, { idempotencyKey })),
  );
}

function checkoutUrl(session: { url: string | null }): string {
  if (!session.url) throw new Error("Stripe returned a Checkout session without a URL");
  return session.url;
}

/** A checkout the catalog can't charge as shown: the offer isn't sold in this currency, or its Stripe Price differs. */
export class CatalogError extends Error {
  constructor(readonly code: "not_offered" | "price_mismatch") {
    super(code);
  }
}

/** The verified Stripe Price of an offer in a currency (its currency, amount and interval equal the shown price). */
async function verifiedPrice(currency: Currency, offer: Offer): Promise<string> {
  const id = stripePriceFor(currency, offer);
  if (!id || pricePoint(currency, offer) === null) throw new CatalogError("not_offered");
  const price = await step("stripe.price_retrieve", () => stripe().prices.retrieve(id));
  if (!priceMatches(price, currency, offer)) throw new CatalogError("price_mismatch");
  return id;
}

type User = { id: string; email: string; name: string; stripeCustomerId?: string | null };
type ExportBack = {
  qrCodeId: string;
  layoutId: string;
  format: "png" | "svg" | "pdf";
  locale: string;
  resolution?: number;
  transparent?: boolean;
  printPack?: boolean;
};

/**
 * Where Stripe returns to: the same export screen with the same code, layout and file settings (design 3.5 / 3.9).
 * The code id is required: the export page looks the code up by it.
 */
export function exportReturnUrl(input: ExportBack) {
  const q = new URLSearchParams({ qr: input.qrCodeId, layout: input.layoutId, format: input.format });
  if (input.resolution !== undefined) q.set("res", String(input.resolution));
  if (input.transparent) q.set("transparent", "1");
  if (input.printPack) q.set("printPack", "1");
  return `${env.NEXT_PUBLIC_APP_URL}/${input.locale}/create/export?${q.toString()}`;
}

type SessionInput = {
  mode: "payment" | "subscription";
  prices: string[];
  back: string;
  metadata: Record<string, string>;
};

/**
 * Stripe Checkout in the site's language (design PR-14 / PR-15), read from the return URL's locale segment (every
 * return URL is /<locale>/…). Locales Stripe Checkout doesn't offer (ar, be, uk) stay `auto`, the browser's language.
 */
const STRIPE_LOCALES: Record<string, Stripe.Checkout.SessionCreateParams.Locale> = {
  de: "de",
  en: "en",
  es: "es",
  fr: "fr",
  hi: "hi-IN",
  id: "id",
  it: "it",
  ja: "ja",
  ko: "ko",
  nl: "nl",
  pl: "pl",
  pt: "pt",
  ru: "ru",
  sv: "sv",
  th: "th",
  tr: "tr",
  vi: "vi",
  zh: "zh",
};
export function stripeLocale(back: string): Stripe.Checkout.SessionCreateParams.Locale {
  const segment = URL.canParse(back) ? new URL(back).pathname.split("/")[1] : undefined;
  return (segment && STRIPE_LOCALES[segment]) || "auto";
}

function sessionParams(customer: string, input: SessionInput): Stripe.Checkout.SessionCreateParams {
  const join = input.back.includes("?") ? "&" : "?";
  return {
    mode: input.mode,
    locale: stripeLocale(input.back),
    customer,
    line_items: input.prices.map((price) => ({ price, quantity: 1 })),
    success_url: `${input.back}${join}checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${input.back}${join}checkout=cancelled`,
    metadata: input.metadata,
    ...(input.mode === "payment"
      ? { payment_intent_data: { metadata: input.metadata } }
      : { subscription_data: { metadata: input.metadata } }),
    allow_promotion_codes: true,
    automatic_tax: { enabled: true },
    customer_update: { address: "auto" },
  };
}

async function session(
  input: SessionInput & {
    user: User;
    purchase?: { qrCodeId: string | null; item: PurchaseItem; lines: PurchaseLine[]; currency: Currency };
  },
): Promise<string> {
  const customer = await customerFor(input.user);
  const created = await step("stripe.session_create", () => stripe().checkout.sessions.create(sessionParams(customer, input)));
  const { purchase } = input;
  if (purchase)
    await step("checkout.order_insert", () =>
      db.insert(schema.purchase).values({
        id: newId(),
        userId: input.user.id,
        qrCodeId: purchase.qrCodeId,
        item: purchase.item,
        lines: purchase.lines,
        stripeCheckoutSessionId: created.id,
        amountTotal: created.amount_total ?? purchase.lines.reduce((s, l) => s + l.amount, 0),
        currency: (created.currency ?? purchase.currency).toLowerCase(),
      }),
    );
  return checkoutUrl(created);
}

const line = (currency: Currency, offer: PurchaseLine["offer"]): PurchaseLine => ({ offer, amount: pricePoint(currency, offer) ?? 0 });

/**
 * Design 3.4 / 7.2 / 7.3: a code's checkout, itemized. Static: Single QR, plus its Print Pack when switched on
 * (eligible mm layouts only). Dynamic: the plan (Starter by default), plus the Print Pack on the first invoice.
 * Returns to the same export screen and settings.
 */
export type CodeCheckout = { url: string } | { error: "not_found" | "owned" | "processing" | "has_plan" };

/**
 * HEY-88: Stripe for one Single QR order. The order id goes on the session (metadata, client_reference_id) and into
 * the idempotency key with the attempt it replaces and the exact parameters, so a retried request gets the same
 * session and a changed one (another file setting, the Print Pack) a new one.
 */
function stripeOrderPort(customer: string, input: SessionInput): CheckoutPort {
  return {
    create: ({ orderId, previous }) => {
      const params = sessionParams(customer, { ...input, metadata: { ...input.metadata, orderId } });
      const hash = createHash("sha256").update(JSON.stringify(params)).digest("hex").slice(0, 16);
      return step("stripe.session_create", () =>
        stripe().checkout.sessions.create(
          { ...params, client_reference_id: orderId },
          { idempotencyKey: `heyqr-order-${orderId}-${previous ?? "first"}-${hash}` },
        ),
      );
    },
    retrieve: async (id) => {
      const s = await step("stripe.session_retrieve", () => stripe().checkout.sessions.retrieve(id));
      return { status: s.status, url: s.url };
    },
    expire: (id) => step("stripe.session_expire", () => stripe().checkout.sessions.expire(id)),
  };
}

export async function createCheckout(
  input: ExportBack & {
    user: User;
    currency: Currency;
    plan?: PlanId;
    /** HEY-211: where Stripe returns instead of Export (the Café Kit's own page, on this app's origin). */
    returnUrl?: string;
  },
): Promise<CodeCheckout> {
  const { user, currency } = input;
  const qr = await db.query.qrCode.findFirst({
    where: and(eq(schema.qrCode.id, input.qrCodeId), eq(schema.qrCode.userId, user.id), isNull(schema.qrCode.deletedAt)),
    with: { layouts: true },
  });
  const layout = qr?.layouts.find((l) => l.id === input.layoutId);
  // The action checks the same; a code and layout that don't belong together never reach Stripe.
  if (!qr || !layout) throw new Error("QR code not found");
  const printPack = Boolean(input.printPack) && layout?.design.layout.unit === "mm" && !qr.printPackAt;
  const back = input.returnUrl ?? exportReturnUrl({ ...input, printPack });
  const metadata: Record<string, string> = {
    userId: user.id,
    qrCodeId: qr.id,
    layoutId: input.layoutId,
    format: input.format,
    kind: "code",
    currency,
    ...(printPack ? { printPack: "1" } : {}),
  };

  if (qr.model === "dynamic") {
    // HEY-133: one plan per account. With a plan the code is activated under it (or the plan changed in the Portal),
    // never sold a second subscription.
    if (await currentPlan(db, user.id)) return { error: "has_plan" };
    const plan = input.plan ?? "starter";
    // The plan recurs; the Print Pack is a one-time price on the subscription's first invoice (Export's "due today").
    const prices = await Promise.all(exportCheckoutOffers("dynamic", printPack, plan).map((o) => verifiedPrice(currency, o)));
    return { url: await session({ user, mode: "subscription", prices, back, metadata: { ...metadata, plan } }) };
  }
  const offers = exportCheckoutOffers("static", printPack);
  const prices = await Promise.all(offers.map((o) => verifiedPrice(currency, o)));
  const port = stripeOrderPort(await customerFor(user), { mode: "payment", prices, back, metadata });
  const result = await singleQrCheckout(db, port, {
    userId: user.id,
    qrCodeId: qr.id,
    layoutId: layout.id,
    charge: {
      item: printPack ? "single_qr_print_pack" : "single_qr",
      lines: [line(currency, "single"), ...(printPack ? [line(currency, "printPack")] : [])],
      currency,
    },
  });
  return result.ok ? { url: result.url } : { error: result.error };
}

/** Design 4.8 "Buy 3 credits" / 10: a Static Pack. Credits are added by the webhook once Stripe confirms payment. */
export async function createPackCheckout(input: {
  user: User;
  currency: Currency;
  pack: "pack3" | "pack10";
  locale: string;
}): Promise<string> {
  const price = await verifiedPrice(input.currency, input.pack);
  return session({
    user: input.user,
    mode: "payment",
    prices: [price],
    back: `${env.NEXT_PUBLIC_APP_URL}/${input.locale}/dashboard/billing`,
    metadata: { userId: input.user.id, kind: "pack", pack: input.pack, currency: input.currency },
    purchase: { qrCodeId: null, item: input.pack, lines: [line(input.currency, input.pack)], currency: input.currency },
  });
}

/**
 * Design 4.8 / 9.1 "Choose Studio" / "Activate Starter": the plan itself, from Pricing, Billing or the trial. With the
 * trial's test code, that code keeps its short link (the webhook activates it under the plan).
 */
export async function createPlanCheckout(input: {
  user: User;
  currency: Currency;
  plan: PlanId;
  locale: string;
  qrCodeId?: string;
  returnTo: "billing" | "trial";
}): Promise<string> {
  const price = await verifiedPrice(input.currency, input.plan);
  const path = input.returnTo === "trial" ? "dashboard/trial" : "dashboard/billing";
  return session({
    user: input.user,
    mode: "subscription",
    prices: [price],
    back: `${env.NEXT_PUBLIC_APP_URL}/${input.locale}/${path}`,
    metadata: {
      userId: input.user.id,
      kind: "plan",
      plan: input.plan,
      currency: input.currency,
      ...(input.qrCodeId ? { qrCodeId: input.qrCodeId } : {}),
    },
  });
}

/**
 * Design 8.2 "Unlock Print Pack": a one-time payment for this code's Print Pack. Returns to Print Preview with the same
 * layout and print settings. The webhook grants it (qr_code.print_pack_at); the client never does.
 */
export async function createPrintPackCheckout(input: {
  user: User;
  currency: Currency;
  qrCodeId: string;
  layoutId: string;
  settings: string;
  locale: string;
  /** HEY-211: where Stripe returns instead of Print Preview (the Café Kit's own page, on this app's origin). */
  returnUrl?: string;
}): Promise<string> {
  const price = await verifiedPrice(input.currency, "printPack");
  const qr = await db.query.qrCode.findFirst({
    where: and(eq(schema.qrCode.id, input.qrCodeId), eq(schema.qrCode.userId, input.user.id), isNull(schema.qrCode.deletedAt)),
  });
  if (!qr) throw new Error("QR code not found");
  const back =
    input.returnUrl ??
    `${env.NEXT_PUBLIC_APP_URL}/${input.locale}/print?${new URLSearchParams({ qr: input.qrCodeId, layout: input.layoutId }).toString()}&${input.settings}`;
  return session({
    user: input.user,
    mode: "payment",
    prices: [price],
    back,
    metadata: { userId: input.user.id, qrCodeId: input.qrCodeId, layoutId: input.layoutId, kind: "print_pack", currency: input.currency },
    purchase: { qrCodeId: input.qrCodeId, item: "print_pack", lines: [line(input.currency, "printPack")], currency: input.currency },
  });
}

/**
 * HEY-92: Export's check for a paid Single QR order still waiting for the webhook (see awaitingFulfillment). If Stripe
 * can't be reached, the screen behaves as before: Pay is shown, and a second checkout is refused ("processing").
 */
export async function pendingPaidCheckout(userId: string, qrCodeId: string) {
  return awaitingFulfillment(
    db,
    async (id) => {
      const s = await stripe().checkout.sessions.retrieve(id);
      return { status: s.status, payment_status: s.payment_status, success_url: s.success_url };
    },
    userId,
    qrCodeId,
  ).catch((error: unknown) => {
    // HEY-175: the screen falls back as documented above; the failed check is still reported.
    reportFailure(error, { operation: "checkout.return_check", severity: "high", route: "/create/export" });
    return null;
  });
}
