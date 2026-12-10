/*
 * Every catalog offer against real Stripe test Checkout, through HeyQR's own checkout and webhook code (no stubs):
 * the Session's line items, amounts and renewal equal the price list; a paid one grants what it sold; a subscription
 * bought at a retired Price keeps its plan and its renewal amount.
 *
 *   DATABASE_URL=postgres://…@localhost:5432/<name>_test EMAIL_SINK_DIR=/tmp/mail PLAYWRIGHT_CORE=… \
 *     node --env-file=.env --conditions=react-server --import tsx scripts/qa/catalog-checkout.ts
 *
 * Needs a migrated, throw-away local database and an sk_test_ key. PLAYWRIGHT_CORE (optional) also pays hosted Checkout
 * with 4242 in a browser. Results: docs/PRICE_CHANGE.md.
 */
import { execFileSync } from "node:child_process";
import { eq } from "drizzle-orm";
import type Stripe from "stripe";
import { DEFAULT_DESIGN, designToLayout } from "../../src/entities/qr/model/design";
import { designSettingsOf } from "../../src/entities/qr/model/design-schema";
import { accountUsage } from "../../src/server/billing/allowances";
import { createCheckout, createPackCheckout, createPlanCheckout, createPrintPackCheckout } from "../../src/server/billing/checkout";
import { renewalPrice } from "../../src/server/billing/portal";
import { stripe } from "../../src/server/billing/stripe";
import { handleStripeEvent } from "../../src/server/billing/webhook";
import { db, schema } from "../../src/server/db";
import type { Currency, PlanId } from "../../src/shared/config/catalog";

const url = new URL(process.env.DATABASE_URL ?? "");
if (url.hostname !== "localhost" || !url.pathname.endsWith("_test")) throw new Error("DATABASE_URL must be a local *_test database");
if (!process.env.STRIPE_SECRET_KEY?.startsWith("sk_test_")) throw new Error("STRIPE_SECRET_KEY must be a test-mode key");
if (!process.env.EMAIL_SINK_DIR) throw new Error("Set EMAIL_SINK_DIR so receipts aren't sent");

/** The requested price list, written out here on purpose: not read from the catalog it checks. */
const LIST = {
  USD: { single: 199, pack3: 399, pack10: 799, printPack: 50, starter: 499, studio: 999 },
  PLN: { single: 799, pack3: 1599, pack10: 3299, printPack: 200, starter: 1999, studio: 3999 },
} as const;
const run = Date.now().toString(36);
let failed = 0;
const check = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${JSON.stringify(got)}${ok ? "" : `  expected ${JSON.stringify(want)}`}`);
};

let n = 0;
async function account() {
  const id = `prices-${run}-${++n}`;
  const [user] = await db
    .insert(schema.user)
    .values({ id, name: "QA", email: `${id}@example.test` })
    .returning();
  if (!user) throw new Error("no user");
  return user;
}
async function code(userId: string, model: "static" | "dynamic", over: Partial<typeof schema.qrCode.$inferInsert> = {}) {
  const id = `qr-${run}-${++n}`;
  const design = { name: "Card", layout: designToLayout(DEFAULT_DESIGN), editor: designSettingsOf(DEFAULT_DESIGN) };
  await db.insert(schema.qrCode).values({
    id,
    userId,
    name: "QA",
    model,
    content: { type: "text", text: "https://example.com" },
    destination: model === "dynamic" ? "https://example.com" : null,
    ...over,
  });
  // A print (mm) layout: the Print Pack is only sold for those.
  const record = { schemaVersion: 1, ...design, layout: { ...design.layout, unit: "mm" as const } };
  await db.insert(schema.qrLayout).values({ id: `l-${id}`, qrCodeId: id, name: "Card", design: record as never });
  return { qrCodeId: id, layoutId: `l-${id}` };
}
const qrRow = (id: string) => db.query.qrCode.findFirst({ where: eq(schema.qrCode.id, id) });

/** The Session behind a Checkout URL: the customer's newest. */
async function sessionOf(userId: string) {
  const u = await db.query.user.findFirst({ where: eq(schema.user.id, userId) });
  // Customers are bound by checkout; read the binding back.
  const list = await stripe().checkout.sessions.list({ customer: u?.stripeCustomerId ?? "", limit: 1, expand: ["data.line_items"] });
  const s = list.data[0];
  if (!s) throw new Error("no session");
  return s;
}
const shape = (s: Stripe.Checkout.Session) => ({
  mode: s.mode,
  currency: s.currency,
  items: s.line_items?.data.map(
    (l) => `${l.description} ${l.price?.unit_amount}${l.price?.recurring ? `/${l.price.recurring.interval}` : ""}`,
  ),
  subtotal: s.amount_subtotal,
});
const NAMES = {
  single: "Single QR",
  pack3: "Static Pack · 3 credits",
  pack10: "Static Pack · 10 credits",
  printPack: "Print Pack",
  starter: "Starter",
  studio: "Studio",
} as const;
type Offer = keyof typeof NAMES;
const want = (c: Currency, offers: Offer[]) => ({
  mode: offers.some((o) => o === "starter" || o === "studio") ? "subscription" : "payment",
  currency: c.toLowerCase(),
  items: offers.map((o) => `${NAMES[o]} ${LIST[c][o]}${o === "starter" || o === "studio" ? "/month" : ""}`),
  subtotal: offers.reduce((sum, o) => sum + LIST[c][o], 0),
});

const toPay: { name: string; url: string; userId: string; qrCodeId: string; offers: Offer[]; currency: Currency }[] = [];
for (const currency of ["USD", "PLN"] as const) {
  const codeCheckout = async (
    name: string,
    model: "static" | "dynamic",
    offers: Offer[],
    o: { printPack?: boolean; plan?: PlanId; pay?: boolean; over?: Partial<typeof schema.qrCode.$inferInsert> } = {},
  ) => {
    const user = await account();
    const qr = await code(user.id, model, o.over);
    const r = await createCheckout({ user, ...qr, currency, format: "png", locale: "en", printPack: o.printPack, plan: o.plan });
    if (!("url" in r)) throw new Error(`${name}: ${r.error}`);
    check(`${currency} ${name}`, shape(await sessionOf(user.id)), want(currency, offers));
    if (o.pay) toPay.push({ name, url: r.url, userId: user.id, qrCodeId: qr.qrCodeId, offers, currency });
  };
  await codeCheckout("Single QR", "static", ["single"]);
  await codeCheckout("Single QR + Print Pack", "static", ["single", "printPack"], { printPack: true, pay: true });
  await codeCheckout("Single QR, Print Pack owned", "static", ["single"], { printPack: true, over: { printPackAt: new Date() } });
  await codeCheckout("Starter (export)", "dynamic", ["starter"]);
  await codeCheckout("Starter + Print Pack", "dynamic", ["starter", "printPack"], { printPack: true, pay: true });
  await codeCheckout("Starter, Print Pack owned", "dynamic", ["starter"], { printPack: true, over: { printPackAt: new Date() } });
  for (const pack of ["pack3", "pack10"] as const) {
    const user = await account();
    await createPackCheckout({ user, currency, pack, locale: "en" });
    check(`${currency} ${NAMES[pack]}`, shape(await sessionOf(user.id)), want(currency, [pack]));
  }
  for (const plan of ["starter", "studio"] as const) {
    const user = await account();
    await createPlanCheckout({ user, currency, plan, locale: "en", returnTo: "billing" });
    check(`${currency} ${NAMES[plan]} (pricing)`, shape(await sessionOf(user.id)), want(currency, [plan]));
  }
  const user = await account();
  const qr = await code(user.id, "static", { purchasedAt: new Date(), status: "active" });
  const payUrl = await createPrintPackCheckout({ user, currency, ...qr, settings: "scale=1", locale: "en" });
  check(`${currency} Print Pack alone`, shape(await sessionOf(user.id)), want(currency, ["printPack"]));
  toPay.push({ name: "Print Pack alone", url: payUrl, userId: user.id, qrCodeId: qr.qrCodeId, offers: ["printPack"], currency });
}

/* A subscriber from before the change: Studio at the old Price, with the metadata of the Starter it was upgraded from. */
const retired = JSON.parse(process.env.STRIPE_PRICES_RETIRED ?? "{}") as { starter: string[]; studio: string[] };
for (const [plan, ids] of Object.entries(retired))
  for (const price of ids) {
    const user = await account();
    const customer = await stripe().customers.create({ email: user.email, metadata: { userId: user.id } });
    await db.update(schema.user).set({ stripeCustomerId: customer.id }).where(eq(schema.user.id, user.id));
    const pm = await stripe().paymentMethods.attach("pm_card_visa", { customer: customer.id });
    const sub = await stripe().subscriptions.create({
      customer: customer.id,
      items: [{ price }],
      default_payment_method: pm.id,
      metadata: { userId: user.id, plan: "starter" },
    });
    await handleStripeEvent({
      id: `evt_${sub.id}`,
      type: "customer.subscription.updated",
      livemode: false,
      data: { object: sub },
    } as never);
    const p = await stripe().prices.retrieve(price);
    const preview = await stripe().invoices.createPreview({ subscription: sub.id });
    check(
      `existing ${plan} at ${p.unit_amount} ${p.currency}: plan, renewal shown, next invoice`,
      [(await accountUsage(db, user.id)).plan?.id, await renewalPrice(sub.id), preview.subtotal],
      [plan, { cents: p.unit_amount, currency: p.currency.toUpperCase() }, p.unit_amount],
    );
    await stripe().subscriptions.cancel(sub.id);
  }

if (process.env.PLAYWRIGHT_CORE) {
  for (const t of toPay) {
    const name = `${t.currency} ${t.name} paid`;
    const before = await sessionOf(t.userId);
    try {
      execFileSync("node", ["scripts/qa/pay-checkout.mjs", t.url, t.currency === "PLN" ? "PL" : "US", name.replace(/\W+/g, "-")], {
        stdio: "pipe",
      });
    } catch (e) {
      // The browser may fail to load the return page (no app is running); Stripe's own status below decides.
      console.log(
        `      browser: ${
          String(e)
            .split("\n")
            .find((l) => /Error:/.test(l) && !/Command failed/.test(l)) ?? "left Checkout with an error"
        }`,
      );
    }
    const s = await stripe().checkout.sessions.retrieve(before.id);
    const subtotal = t.offers.reduce((sum, o) => sum + LIST[t.currency][o], 0);
    check(name, [s.status, s.payment_status, s.amount_subtotal], ["complete", "paid", subtotal]);
    if (s.status !== "complete") continue;
    console.log(`      total ${s.amount_total} (tax ${s.total_details?.amount_tax})`);
    const event = { id: `evt_${s.id}`, type: "checkout.session.completed", livemode: false, data: { object: s } };
    await handleStripeEvent(event as never);
    const row = await qrRow(t.qrCodeId);
    check(`${name}: webhook grants`, [row?.status, row?.printPackAt !== null], ["active", true]);
    check(`${name}: same event again`, await handleStripeEvent(event as never), false);
    if (typeof s.subscription === "string") {
      const preview = await stripe().invoices.createPreview({ subscription: s.subscription });
      check(`${name}: next invoice is the plan alone`, preview.subtotal, LIST[t.currency].starter);
      await stripe().subscriptions.cancel(s.subscription);
    } else {
      const order = await db.query.purchase.findFirst({ where: eq(schema.purchase.userId, t.userId) });
      check(
        `${name}: order`,
        [order?.status, order?.lines],
        ["paid", t.offers.map((offer) => ({ offer, amount: LIST[t.currency][offer] }))],
      );
    }
  }
}
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
