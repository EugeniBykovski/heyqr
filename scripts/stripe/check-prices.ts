/*
 * Read-only release check of the Stripe configuration: changes nothing in Stripe, prints no customer data.
 *
 *   STRIPE_SECRET_KEY=rk_live_… STRIPE_PRICES='…' STRIPE_PRICES_RETIRED='…' node --import tsx scripts/stripe/check-prices.ts --live
 *   (without --live: a test-mode key and test-mode IDs)
 *
 * Use the values Vercel has, and a restricted key with read access to Prices and Subscriptions (Accounts too, for the
 * settlement currency). Checks that each of the 12 Prices has the catalog's amount, currency, type and interval, and
 * that every running subscription is at a Price the webhook can name a plan for.
 */
import Stripe from "stripe";
import { CURRENCIES, isPlanId, OFFERS, PRICE_POINTS, type PlanId } from "../../src/shared/config/catalog";

const live = process.argv.includes("--live");
const key = process.env.STRIPE_SECRET_KEY ?? "";
if (!(live ? /^(sk|rk)_live_/ : /^(sk|rk)_test_/).test(key))
  throw new Error(`STRIPE_SECRET_KEY must be a ${live ? "live" : "test"}-mode key`);
const stripe = new Stripe(key);

let problems = 0;
const report = (ok: boolean, text: string) => {
  if (!ok) problems++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${text}`);
};
const describe = (p: Stripe.Price) =>
  `${p.unit_amount} ${p.currency} ${p.recurring ? `every ${p.recurring.interval_count} ${p.recurring.interval}` : "one-time"}${p.active ? "" : ", archived"}`;
const productOf = (p: Stripe.Price) => (typeof p.product === "string" ? p.product : p.product.id);
const retrieve = (id: string) =>
  stripe.prices.retrieve(id).catch((e: unknown) => {
    // Only "no such Price" is a finding; a key without access or an outage stops the check.
    if (e instanceof Stripe.errors.StripeInvalidRequestError && e.code === "resource_missing") return null;
    throw e;
  });

const account = await stripe.accounts.retrieveCurrent().catch(() => null);
console.log(
  account
    ? `${live ? "LIVE" : "test"} account ${account.id}, settles in ${account.default_currency?.toUpperCase()}`
    : "Settlement currency not readable with this key: check it in the Dashboard",
);

const sold = JSON.parse(process.env.STRIPE_PRICES || "{}") as Record<string, Record<string, string> | undefined>;
const retired = JSON.parse(process.env.STRIPE_PRICES_RETIRED || "{}") as Partial<Record<PlanId, string[]>>;
/** Price ID → the plan the webhook resolves it to (src/server/billing/catalog.ts planForPrice). */
const known = new Map<string, PlanId>();
const planProducts = new Map<string, PlanId>();
const seen = new Set<string>();

console.log("\nSTRIPE_PRICES");
for (const currency of CURRENCIES)
  for (const offer of OFFERS) {
    const id = sold[currency]?.[offer];
    const want = `${PRICE_POINTS[currency][offer]} ${currency.toLowerCase()} ${isPlanId(offer) ? "every 1 month" : "one-time"}`;
    const price = id ? await retrieve(id) : null;
    const got = price ? describe(price) : id ? "no such Price in this account" : "not set";
    const twice = id !== undefined && seen.has(id);
    if (id) seen.add(id);
    report(
      got === want && !twice,
      `${currency} ${offer}: ${got}${got === want ? "" : `, expected ${want}`}${twice ? ", used twice" : ""}  ${id ?? ""}`,
    );
    if (id && price && isPlanId(offer)) {
      known.set(id, offer);
      planProducts.set(productOf(price), offer);
    }
  }

console.log("\nSTRIPE_PRICES_RETIRED");
for (const plan of ["starter", "studio"] as const)
  for (const id of retired[plan] ?? []) {
    const price = await retrieve(id);
    const product = price ? planProducts.get(productOf(price)) : undefined;
    const ok = Boolean(price?.recurring) && (product === undefined || product === plan);
    report(
      ok,
      `${plan}: ${price ? describe(price) : "no such Price in this account"}${product && product !== plan ? `, a ${product} Product` : ""}  ${id}`,
    );
    if (price) known.set(id, plan);
  }

// Running subscriptions by Price; only counts are printed.
const running = new Map<string, { price: Stripe.Price; n: number }>();
for await (const sub of stripe.subscriptions.list({ status: "all", limit: 100 })) {
  if (sub.status === "canceled" || sub.status === "incomplete_expired") continue;
  for (const { price } of sub.items.data) {
    const row = running.get(price.id) ?? { price, n: 0 };
    row.n++;
    running.set(price.id, row);
  }
}
console.log("\nRunning subscriptions by Price");
if (!running.size) console.log("none");
for (const [id, { price, n }] of running) {
  const plan = known.get(id);
  report(
    plan !== undefined,
    `${n} × ${describe(price)}: ${plan ?? `not in STRIPE_PRICES or STRIPE_PRICES_RETIRED (Product ${productOf(price)})`}  ${id}`,
  );
}

console.log(problems ? `\n${problems} problem(s)` : "\nEverything matches");
process.exit(problems ? 1 : 0);
