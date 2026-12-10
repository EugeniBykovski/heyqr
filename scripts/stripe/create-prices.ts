/*
 * New Stripe Prices for the catalog's current amounts (src/shared/config/catalog.ts), on the Products already in use.
 *
 *   node --env-file=.env --import tsx scripts/stripe/create-prices.ts            what would be created (no changes)
 *   node --env-file=.env --import tsx scripts/stripe/create-prices.ts --apply    create them in test mode
 *   … --apply --live                                                             live mode (needs an sk_live_ key)
 *
 * Reads STRIPE_SECRET_KEY, STRIPE_PRICES (the Prices sold now) and STRIPE_PRICES_RETIRED. For each currency and offer
 * the current Price names the Product, interval and tax behavior; only the amount changes. An active Price of that
 * Product that already has the catalog's amount and the same settings is reused, so running it again creates nothing.
 * Nothing is archived or edited: existing subscriptions keep their Price. Prints the two variables to set next
 * (docs/PRICE_CHANGE.md). It never reads or writes HeyQR's database.
 */
import Stripe from "stripe";
import { CURRENCIES, isPlanId, OFFERS, PLANS, PRICE_POINTS, type PlanId } from "../../src/shared/config/catalog";

const apply = process.argv.includes("--apply");
const live = process.argv.includes("--live");
const key = process.env.STRIPE_SECRET_KEY ?? "";
const wanted = live ? /^(sk|rk)_live_/ : /^(sk|rk)_test_/;
if (!wanted.test(key)) throw new Error(`STRIPE_SECRET_KEY must be a ${live ? "live" : "test"}-mode key${live ? "" : " (or pass --live)"}`);
const stripe = new Stripe(key);

// Stripe's minimum charge is the settlement currency's after conversion: 2.00 PLN for an account that settles in PLN.
const account = await stripe.accounts.retrieveCurrent().catch(() => null);
console.log(
  account
    ? `${live ? "LIVE" : "test"} account ${account.id}: settles in ${account.default_currency?.toUpperCase()}\n`
    : "Settlement currency: not readable with this key, check it in the Dashboard\n",
);

const sold = JSON.parse(process.env.STRIPE_PRICES || "{}") as Record<string, Record<string, string> | undefined>;
const retired = JSON.parse(process.env.STRIPE_PRICES_RETIRED || "{}") as Partial<Record<PlanId, string[]>>;
const next: Record<string, Record<string, string>> = {};
const old: Record<PlanId, Set<string>> = { starter: new Set(retired.starter), studio: new Set(retired.studio) };

for (const currency of CURRENCIES) {
  const row: Record<string, string> = {};
  next[currency] = row;
  for (const offer of OFFERS) {
    const amount = PRICE_POINTS[currency][offer];
    const currentId = sold[currency]?.[offer];
    if (!currentId) throw new Error(`STRIPE_PRICES has no ${currency} ${offer}: its Product can't be found`);
    const current = await stripe.prices.retrieve(currentId);
    const product = typeof current.product === "string" ? current.product : current.product.id;
    const interval = current.recurring?.interval ?? null;
    if (current.currency.toUpperCase() !== currency || interval !== (offer in PLANS ? "month" : null))
      throw new Error(`${currentId} isn't a ${currency} ${offer} Price`);

    const same = (p: Stripe.Price) =>
      p.active &&
      p.currency === current.currency &&
      p.unit_amount === amount &&
      (p.recurring?.interval ?? null) === interval &&
      (p.recurring?.interval_count ?? null) === (current.recurring?.interval_count ?? null) &&
      p.tax_behavior === current.tax_behavior;
    let match: Stripe.Price | undefined = same(current) ? current : undefined;
    if (!match)
      for await (const p of stripe.prices.list({ product, currency: current.currency, active: true, limit: 100 })) if (same(p)) match ??= p;
    let state = match ? "exists" : "to create";
    if (!match && apply) {
      match = await stripe.prices.create(
        {
          product,
          currency: current.currency,
          unit_amount: amount,
          ...(current.recurring
            ? { recurring: { interval: current.recurring.interval, interval_count: current.recurring.interval_count } }
            : {}),
          // "unspecified" is the account's Stripe Tax default and can't be sent; leaving it out keeps it.
          ...(current.tax_behavior && current.tax_behavior !== "unspecified" ? { tax_behavior: current.tax_behavior } : {}),
        },
        { idempotencyKey: `heyqr-price-${product}-${current.currency}-${amount}-${interval ?? "once"}` },
      );
      state = "created";
    }
    if (match) row[offer] = match.id;
    if (match && match.id !== currentId && isPlanId(offer)) old[offer].add(currentId);
    console.log(
      `${currency} ${offer.padEnd(9)} ${String(current.unit_amount).padStart(5)} → ${String(amount).padStart(4)}  ${state.padEnd(9)} ${match?.id ?? "-"}  (was ${currentId})`,
    );
  }
}

if (CURRENCIES.every((c) => OFFERS.every((o) => next[c]?.[o]))) {
  console.log("\nSet together, in the release that ships the new catalog:\n");
  console.log(`STRIPE_PRICES='${JSON.stringify(next)}'`);
  console.log(`STRIPE_PRICES_RETIRED='${JSON.stringify({ starter: [...old.starter], studio: [...old.studio] })}'`);
  console.log(`STRIPE_PRICE_STATIC=${next.USD?.single}`);
  console.log(`STRIPE_PRICE_DYNAMIC_MONTHLY=${next.USD?.starter}`);
  console.log(`STRIPE_PRICE_PRINT_PACK=${next.USD?.printPack}   # only if it is set today`);
} else console.log("\nDry run: nothing was created. Run again with --apply.");
