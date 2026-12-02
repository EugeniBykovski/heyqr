import { describe, expect, it } from "vitest";
import { exportCheckoutOffers, orderTotals } from "./catalog-core";

describe("export checkout offers and totals", () => {
  it("lists the code's own offer, then the Print Pack when chosen", () => {
    expect(exportCheckoutOffers("dynamic", false)).toEqual(["starter"]);
    expect(exportCheckoutOffers("dynamic", true)).toEqual(["starter", "printPack"]);
    expect(exportCheckoutOffers("dynamic", true, "studio")).toEqual(["studio", "printPack"]);
    expect(exportCheckoutOffers("static", true)).toEqual(["single", "printPack"]);
  });

  it("due today is the plan's first month plus one-time items; only the plan renews", () => {
    expect(orderTotals([{ offer: "starter", cents: 900 }])).toEqual({ dueTodayCents: 900, renewalCents: 900 });
    expect(
      orderTotals([
        { offer: "starter", cents: 900 },
        { offer: "printPack", cents: 299 },
      ]),
    ).toEqual({ dueTodayCents: 1199, renewalCents: 900 });
    expect(
      orderTotals([
        { offer: "single", cents: 499 },
        { offer: "printPack", cents: 299 },
      ]),
    ).toEqual({ dueTodayCents: 798, renewalCents: null });
    expect(orderTotals([])).toEqual({ dueTodayCents: 0, renewalCents: null });
  });

  it("refuses amounts that aren't whole minor units", () => {
    expect(() => orderTotals([{ offer: "printPack", cents: 2.99 }])).toThrow(RangeError);
  });
});
