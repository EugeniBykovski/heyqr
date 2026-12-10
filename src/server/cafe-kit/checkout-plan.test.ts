import { describe, expect, it } from "vitest";
import { checkoutStep, kitCheckoutPlan, type KitAccount, type KitCode } from "./checkout-plan";

const prices = { single: 199, printPack: 50, starter: 499 };
const draft: KitCode = { model: "dynamic", status: "draft", shortCode: null, isTrial: false, purchasedAt: null, printPackAt: null };
const none: KitAccount = { entitled: false, plan: null, credits: 0, trial: "none", trialCoversCode: false };
const starter = (used: number, packsUsed = 0): KitAccount["plan"] => ({
  id: "starter",
  dynamic: { used, limit: 5 },
  packs: { used: packsUsed, limit: 0 },
  unlocks: { used: 0, limit: 10 },
});
const studio = (packsUsed: number): KitAccount["plan"] => ({
  id: "studio",
  dynamic: { used: 3, limit: 25 },
  packs: { used: packsUsed, limit: 5 },
  unlocks: { used: 0, limit: 40 },
});

describe("Café Kit checkout plan (HEY-211, Handoff · Entitlements §3)", () => {
  it("no plan, Dynamic: Starter and one Print Pack in one Stripe Checkout, listed as two kinds of charge", () => {
    const p = kitCheckoutPlan(draft, none, prices);
    expect(p.kind).toBe("ready");
    if (p.kind !== "ready") return;
    expect(p.actions).toEqual(["checkout_subscription"]);
    expect(p.lines).toEqual([
      { part: "ongoing", key: "starter", cents: 499 },
      { part: "once", key: "pack", cents: 50 },
    ]);
    expect(p.dueCents).toBe(549);
  });

  it("offers the Starter trial when the account can use it, and then charges only the Print Pack", () => {
    const p = kitCheckoutPlan(draft, { ...none, trial: "start" }, prices, "trial");
    expect(p.kind === "ready" && p.actions).toEqual(["trial", "checkout_pack"]);
    expect(p.dueCents).toBe(50);
    expect(kitCheckoutPlan(draft, { ...none, trial: "start" }, prices).kind === "ready").toBe(true);
  });

  it("a plan with a free slot activates the code (one slot) and sells one Print Pack", () => {
    const p = kitCheckoutPlan(draft, { ...none, plan: starter(2) }, prices);
    expect(p.kind === "ready" && p.actions).toEqual(["activate", "checkout_pack"]);
    expect(p.lines[0]).toEqual({ part: "ongoing", key: "plan", plan: "starter", used: 2, limit: 5, adds: true });
    expect(p.dueCents).toBe(50);
  });

  it("a plan at its Dynamic limit is blocked, with nothing charged", () => {
    const p = kitCheckoutPlan(draft, { ...none, plan: starter(5) }, prices);
    expect(p.kind).toBe("blocked");
    expect(p.dueCents).toBe(0);
  });

  it("Studio uses one of its 5 included Print Packs: nothing to pay", () => {
    const p = kitCheckoutPlan(draft, { ...none, plan: studio(1) }, prices);
    expect(p.kind === "ready" && p.actions).toEqual(["activate", "pack_allowance"]);
    expect(p.lines[1]).toEqual({ part: "once", key: "packIncluded", left: 4, limit: 5 });
    expect(p.dueCents).toBe(0);
    expect(checkoutStep(p.kind === "ready" ? p.actions : [])).toBeUndefined();
  });

  it("Studio with its allowance used this month pays the Print Pack", () => {
    const p = kitCheckoutPlan(draft, { ...none, plan: studio(5) }, prices);
    expect(p.kind === "ready" && p.actions).toEqual(["activate", "checkout_pack"]);
  });

  it("an owned kit is 'Already purchased': no checkout, no allowance", () => {
    const live = { ...draft, status: "active", shortCode: "fErn1ab", printPackAt: new Date() };
    const p = kitCheckoutPlan(live, { ...none, entitled: true, plan: starter(3) }, prices);
    expect(p.kind).toBe("owned");
    expect(p.dueCents).toBe(0);
    expect(p.lines.at(-1)).toEqual({ part: "once", key: "packOwned" });
  });

  it("a live code without its Print Pack only buys the Print Pack (retry after activation)", () => {
    const live = { ...draft, status: "active", shortCode: "fErn1ab" };
    const p = kitCheckoutPlan(live, { ...none, entitled: true, plan: starter(3) }, prices);
    expect(p.kind === "ready" && p.actions).toEqual(["checkout_pack"]);
  });

  it("Static: Single QR and the Print Pack in one order; included unlocks and credits come first", () => {
    const s: KitCode = { ...draft, model: "static" };
    const buy = kitCheckoutPlan(s, none, prices);
    expect(buy.kind === "ready" && buy.actions).toEqual(["checkout_single"]);
    expect(buy.dueCents).toBe(249);
    expect(buy.lines[0]).toEqual({ part: "ongoing", key: "none" });
    const credit = kitCheckoutPlan(s, { ...none, credits: 2 }, prices);
    expect(credit.kind === "ready" && credit.actions).toEqual(["unlock_credit", "checkout_pack"]);
    const unlock = kitCheckoutPlan(s, { ...none, plan: studio(0) }, prices);
    expect(unlock.kind === "ready" && unlock.actions).toEqual(["unlock_plan", "pack_allowance"]);
    expect(unlock.dueCents).toBe(0);
  });

  it("Static, unlocks used up but a Print Pack left in the plan: pays the Single QR only", () => {
    const s: KitCode = { ...draft, model: "static" };
    const plan = { ...studio(1), unlocks: { used: 40, limit: 40 } } as KitAccount["plan"];
    const p = kitCheckoutPlan(s, { ...none, plan }, prices);
    // The allowance first: the code then owns its Print Pack and the checkout charges nothing for it.
    expect(p.kind === "ready" && p.actions).toEqual(["pack_allowance", "checkout_single"]);
    expect(p.lines.at(-1)).toEqual({ part: "once", key: "packIncluded", left: 4, limit: 5 });
    expect(p.dueCents).toBe(199);
    // Owned already: nothing for the pack either.
    const owned = kitCheckoutPlan({ ...s, printPackAt: new Date() }, none, prices);
    expect(owned.kind === "ready" && owned.actions).toEqual(["checkout_single"]);
    expect(owned.dueCents).toBe(199);
  });
});
