import { describe, expect, it } from "vitest";
import { exportCheckoutOffers, formatMoney, orderTotals, PRICE_POINTS, type Currency, type PlanId } from "./catalog";

/* The price list of 2026-12-10 as customers read it, and the totals of one checkout, before tax. */
const shown = (cents: number | null, currency: Currency) => formatMoney(cents, currency).replace(/\s/g, " ");
const totals = (currency: Currency, model: "static" | "dynamic", printPack: boolean, plan?: PlanId) => {
  const t = orderTotals(exportCheckoutOffers(model, printPack, plan).map((offer) => ({ offer, cents: PRICE_POINTS[currency][offer] })));
  return [shown(t.dueTodayCents, currency), t.renewalCents === null ? null : shown(t.renewalCents, currency)];
};

describe("price list", () => {
  it("is written the way each market writes money", () => {
    expect(Object.values(PRICE_POINTS.USD).map((c) => shown(c, "USD"))).toEqual(["$1.99", "$3.99", "$7.99", "$4.99", "$9.99", "$0.50"]);
    expect(Object.values(PRICE_POINTS.PLN).map((c) => shown(c, "PLN"))).toEqual([
      "7,99 zł",
      "15,99 zł",
      "32,99 zł",
      "19,99 zł",
      "39,99 zł",
      "2,09 zł",
    ]);
  });

  it("Single QR + Print Pack is one payment; a plan + Print Pack renews at the plan alone", () => {
    expect(totals("USD", "static", true)).toEqual(["$2.49", null]);
    expect(totals("PLN", "static", true)).toEqual(["10,08 zł", null]);
    expect(totals("USD", "dynamic", true)).toEqual(["$5.49", "$4.99"]);
    expect(totals("PLN", "dynamic", true)).toEqual(["22,08 zł", "19,99 zł"]);
  });

  it("without a Print Pack to pay for (owned or included), it adds nothing", () => {
    expect(totals("USD", "static", false)).toEqual(["$1.99", null]);
    expect(totals("PLN", "dynamic", false)).toEqual(["19,99 zł", "19,99 zł"]);
  });
});
