import type { PlanId } from "@/shared/config/catalog-core";

/*
 * HEY-211 "Before checkout" (design HEY-211 · 11–13, PR-10–12, Handoff · Entitlements §3). The three pieces share one QR,
 * so one Print Pack covers them all; the ongoing Dynamic plan and the one-time print export are separate lines. The
 * same order of paths as Export (create/export: owned → activate | subscribe; unlock → credit → buy): the cheapest
 * honest way with this account's plan, allowances, credits and trial. One pure function for the review page and the
 * checkout action, so what is shown is what is done. No Café Kit SKU: only the catalog's offers.
 */

export type KitCode = {
  model: "static" | "dynamic";
  status: string;
  shortCode: string | null;
  isTrial: boolean;
  purchasedAt: Date | null;
  printPackAt: Date | null;
};

export type KitAccount = {
  /** canDownload for the code (the server's entitlement check). */
  entitled: boolean;
  plan: {
    id: PlanId;
    dynamic: { used: number; limit: number };
    packs: { used: number; limit: number };
    unlocks: { used: number; limit: number };
  } | null;
  credits: number;
  /** Whether the Starter trial can put this code live now: "start" (never used), "use" (running, slot free). */
  trial: "start" | "use" | "none";
  /** Whether the trial runs and this code is its test code. */
  trialCoversCode: boolean;
};

export type KitPrices = { single: number; printPack: number; starter: number };

export type KitLine =
  | { part: "ongoing"; key: "plan"; plan: PlanId; used: number; limit: number; adds: boolean }
  | { part: "ongoing"; key: "starter"; cents: number }
  | { part: "ongoing"; key: "trial"; cents: number }
  | { part: "ongoing"; key: "none" }
  | { part: "once"; key: "pack"; cents: number }
  | { part: "once"; key: "packIncluded"; left: number; limit: number }
  | { part: "once"; key: "packOwned" }
  | { part: "once"; key: "single"; cents: number }
  | { part: "once"; key: "unlockIncluded"; left: number; limit: number }
  | { part: "once"; key: "credit"; credits: number };

export type KitAction =
  "activate" | "trial" | "unlock_plan" | "unlock_credit" | "pack_allowance" | "checkout_subscription" | "checkout_single" | "checkout_pack";

export type KitCheckoutPlan =
  | { kind: "owned"; lines: KitLine[]; dueCents: 0 }
  | { kind: "blocked"; reason: "limit"; lines: KitLine[]; dueCents: 0 }
  | { kind: "ready"; lines: KitLine[]; dueCents: number; actions: KitAction[]; trialOffered: boolean };

/** Live: the short link redirects (under the plan, or the running trial's test code). */
const isLive = (code: KitCode, account: KitAccount) =>
  code.model === "dynamic" && code.status === "active" && code.shortCode !== null && (!code.isTrial || account.trialCoversCode);

export function kitCheckoutPlan(code: KitCode, account: KitAccount, prices: KitPrices, option: "plan" | "trial" = "plan"): KitCheckoutPlan {
  const { plan } = account;
  const lines: KitLine[] = [];
  const actions: KitAction[] = [];
  let due = 0;
  const packLeft = plan ? Math.max(0, plan.packs.limit - plan.packs.used) : 0;
  /** The Print Pack after the code itself is covered: owned, from the plan's allowance, or bought once. */
  const pack = () => {
    if (code.printPackAt) return lines.push({ part: "once", key: "packOwned" });
    if (packLeft > 0 && plan) {
      actions.push("pack_allowance");
      return lines.push({ part: "once", key: "packIncluded", left: packLeft, limit: plan.packs.limit });
    }
    actions.push("checkout_pack");
    due += prices.printPack;
    return lines.push({ part: "once", key: "pack", cents: prices.printPack });
  };

  if (code.model === "dynamic") {
    const live = isLive(code, account);
    const trialOffered = !live && !plan && account.trial !== "none";
    if (live) {
      if (plan && !code.isTrial)
        lines.push({ part: "ongoing", key: "plan", plan: plan.id, used: plan.dynamic.used, limit: plan.dynamic.limit, adds: false });
      else lines.push({ part: "ongoing", key: "trial", cents: prices.starter });
    } else if (plan) {
      if (plan.dynamic.used >= plan.dynamic.limit)
        return {
          kind: "blocked",
          reason: "limit",
          lines: [{ part: "ongoing", key: "plan", plan: plan.id, used: plan.dynamic.used, limit: plan.dynamic.limit, adds: true }],
          dueCents: 0,
        };
      actions.push("activate");
      lines.push({ part: "ongoing", key: "plan", plan: plan.id, used: plan.dynamic.used, limit: plan.dynamic.limit, adds: true });
    } else if (option === "trial" && trialOffered) {
      actions.push("trial");
      lines.push({ part: "ongoing", key: "trial", cents: prices.starter });
    } else {
      // Starter and the Print Pack on one Stripe Checkout (subscription with the pack on its first invoice), as Export.
      lines.push({ part: "ongoing", key: "starter", cents: prices.starter });
      if (code.printPackAt) lines.push({ part: "once", key: "packOwned" });
      else lines.push({ part: "once", key: "pack", cents: prices.printPack });
      due = prices.starter + (code.printPackAt ? 0 : prices.printPack);
      return { kind: "ready", lines, dueCents: due, actions: ["checkout_subscription"], trialOffered };
    }
    if (account.entitled && code.printPackAt && live)
      return { kind: "owned", lines: [...lines, { part: "once", key: "packOwned" }], dueCents: 0 };
    pack();
    return { kind: "ready", lines, dueCents: due, actions, trialOffered };
  }

  lines.push({ part: "ongoing", key: "none" });
  if (code.purchasedAt) {
    if (code.printPackAt && account.entitled) return { kind: "owned", lines: [...lines, { part: "once", key: "packOwned" }], dueCents: 0 };
  } else {
    const unlocksLeft = plan ? Math.max(0, plan.unlocks.limit - plan.unlocks.used) : 0;
    if (plan && unlocksLeft > 0) {
      actions.push("unlock_plan");
      lines.push({ part: "once", key: "unlockIncluded", left: unlocksLeft, limit: plan.unlocks.limit });
    } else if (account.credits > 0) {
      actions.push("unlock_credit");
      lines.push({ part: "once", key: "credit", credits: account.credits });
    } else {
      // Single QR and the Print Pack in one order (single_qr_print_pack), as Export. A Print Pack left in the plan's
      // allowance is applied first: the code then owns it, so createCheckout charges the Single QR alone.
      lines.push({ part: "once", key: "single", cents: prices.single });
      due = prices.single;
      if (code.printPackAt) lines.push({ part: "once", key: "packOwned" });
      else if (packLeft > 0 && plan) {
        actions.push("pack_allowance");
        lines.push({ part: "once", key: "packIncluded", left: packLeft, limit: plan.packs.limit });
      } else {
        lines.push({ part: "once", key: "pack", cents: prices.printPack });
        due += prices.printPack;
      }
      actions.push("checkout_single");
      return { kind: "ready", lines, dueCents: due, actions, trialOffered: false };
    }
  }
  pack();
  return { kind: "ready", lines, dueCents: due, actions, trialOffered: false };
}

/** The one action of a plan that leaves HeyQR for Stripe, if any (always the last). */
export const checkoutStep = (actions: KitAction[]) => actions.find((a) => a.startsWith("checkout_"));
