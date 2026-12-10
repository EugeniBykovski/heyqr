import { OFFERS, type Currency, type Offer } from "./catalog-core";

export * from "./catalog-core";

/*
 * Design 4.8 / 7.1 offers and the currencies they are shown and charged in (USD / PLN). One authoritative table: every
 * page shows these amounts and checkout charges only a Stripe Price whose currency, amount and interval equal them
 * (src/server/billing/catalog.ts). USD and PLN are separate price points from the design, never converted. An offer
 * without a Stripe Price in a currency is shown as unavailable there.
 */

/**
 * The owner's price list of 2026-12-10, in minor units (cents / grosz): Single QR, Static Pack 3 / 10, Starter / month,
 * Studio / month, Print Pack per QR. Changing an amount needs new Stripe Prices in the same release
 * (docs/PRICE_CHANGE.md); existing subscriptions keep the Stripe Price they were bought at.
 */
export const PRICE_POINTS: Record<Currency, Record<Offer, number>> = {
  USD: { single: 199, pack3: 399, pack10: 799, starter: 499, studio: 999, printPack: 50 },
  PLN: { single: 799, pack3: 1599, pack10: 3299, starter: 1999, studio: 3999, printPack: 209 },
};

/** The display price of an offer in a currency (minor units), or null when that currency has no price for it. */
export const pricePoint = (currency: Currency, offer: Offer): number | null => PRICE_POINTS[currency][offer] ?? null;

/** Every offer's price in one currency (null: not offered in that currency). */
export function priceSheet(currency: Currency): Record<Offer, number | null> {
  return Object.fromEntries(OFFERS.map((o) => [o, pricePoint(currency, o)])) as Record<Offer, number | null>;
}

/** The product's default currency, also for a saved preference that is no longer offered (e.g. EUR, GBP). */
export const DEFAULT_CURRENCY: Currency = "USD";
