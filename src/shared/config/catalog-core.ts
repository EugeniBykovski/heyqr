/*
 * Design 4.8 catalog constants that don't depend on configuration: the currencies (USD / PLN), offers, plans,
 * Static Pack sizes and how money is written. Safe to import anywhere (no environment access).
 */
/** Product decision (HEY-60): current prices and new purchases are in USD and PLN only. */
export const CURRENCIES = ["USD", "PLN"] as const;
export type Currency = (typeof CURRENCIES)[number];
export const CURRENCY_COOKIE = "heyqr_currency";
export const isCurrency = (v: unknown): v is Currency => typeof v === "string" && (CURRENCIES as readonly string[]).includes(v);

export const OFFERS = ["single", "pack3", "pack10", "starter", "studio", "printPack"] as const;
export type Offer = (typeof OFFERS)[number];

/** Design PLANS: live Dynamic slots, static unlocks and included Print Packs per billing month. */
export const PLANS = {
  starter: { id: "starter", dyn: 5, unlocks: 10, packs: 0 },
  studio: { id: "studio", dyn: 25, unlocks: 40, packs: 5 },
} as const;
export type PlanId = keyof typeof PLANS;

/**
 * HEY-135: monthly scans per code above which a plan's usage is worth a look (monitoring only). They never limit,
 * pause or slow a redirect: a valid code keeps redirecting at and above them.
 */
export const SCAN_MONITOR_THRESHOLDS: Record<PlanId, number> = { starter: 10_000, studio: 100_000 };
export const isPlanId = (v: unknown): v is PlanId => v === "starter" || v === "studio";

/** Design Pricing · Free: "Up to 10 saved drafts when signed in". Saving an 11th new draft is refused on the server. */
export const DRAFT_LIMIT = 10;

/** Static Packs: credits per pack. One credit unlocks one static QR; credits don't expire. */
export const PACK_CREDITS = { pack3: 3, pack10: 10 } as const;

/** Design MONEY_LOCALE: each currency is written the way its market writes it ($4.99, 19,99 zł). */
const MONEY_LOCALE: Record<Currency, string> = { USD: "en-US", PLN: "pl-PL" };

/** A price in minor units, formatted for its currency; "—" when the offer has no price in that currency. */
export function formatMoney(cents: number | null, currency: Currency): string {
  if (cents === null) return "—";
  return new Intl.NumberFormat(MONEY_LOCALE[currency], { style: "currency", currency }).format(cents / 100);
}

/** A plan bills every month from its first invoice; every other offer is charged once. */
export const isRecurringOffer = (offer: Offer): boolean => isPlanId(offer);

/**
 * The offers of one export checkout, in Stripe line-item order: the code's own (Single QR for a static code, the plan
 * for a dynamic one) and, when chosen, the Print Pack. The server creates the Stripe Checkout from this list and the
 * Export summary totals the same list, so what is shown is what Stripe charges.
 */
export function exportCheckoutOffers(model: "static" | "dynamic", printPack: boolean, plan: PlanId = "starter"): Offer[] {
  return [model === "dynamic" ? plan : "single", ...(printPack ? (["printPack"] as const) : [])];
}

/**
 * What a checkout of these offers costs, in integer minor units, before tax: due today (the first invoice: the
 * plan's first month plus every one-time item) and on each renewal (the plan alone; null when nothing recurs).
 */
export function orderTotals(items: readonly { offer: Offer; cents: number }[]): { dueTodayCents: number; renewalCents: number | null } {
  let dueTodayCents = 0;
  let renewalCents: number | null = null;
  for (const item of items) {
    if (!Number.isInteger(item.cents) || item.cents < 0) throw new RangeError(`Invalid amount for ${item.offer}`);
    dueTodayCents += item.cents;
    if (isRecurringOffer(item.offer)) renewalCents = (renewalCents ?? 0) + item.cents;
  }
  return { dueTodayCents, renewalCents };
}
