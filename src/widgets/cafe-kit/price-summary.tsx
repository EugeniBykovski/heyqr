import { getTranslations } from "next-intl/server";
import type { KitCheckoutPlan, KitLine } from "@/server/cafe-kit/checkout-plan";
import { formatMoney, type Currency } from "@/shared/config/catalog";

/**
 * Design PriceSummary (HEY-211 · 11–13, PR-10–12): the ongoing Dynamic plan and the one-time print export as two
 * separate parts, each line from the server's checkout plan, then what is due today.
 */
export async function KitPriceSummary({
  plan,
  currency,
  model,
}: {
  plan: KitCheckoutPlan;
  currency: Currency;
  model: "static" | "dynamic";
}) {
  const t = await getTranslations("cafeKit.review");
  const tp = await getTranslations("print");
  const money = (c: number) => formatMoney(c, currency);
  const row = (l: KitLine): [string, string] => {
    switch (l.key) {
      case "plan":
        return [
          t("line.plan", { plan: tp(`plan.${l.plan}`) }),
          t(l.adds ? "line.planUses" : "line.planHas", { limit: l.limit, used: l.used }),
        ];
      case "starter":
        return [t("line.starter"), t("line.starterValue", { price: money(l.cents) })];
      case "trial":
        return [t("line.trial"), t("line.trialValue", { price: money(l.cents) })];
      case "none":
        return [t("line.none"), t("line.noneValue")];
      case "pack":
        return [t("line.pack"), money(l.cents)];
      case "packIncluded":
        return [t("line.pack"), t("line.packIncluded", { left: l.left, limit: l.limit })];
      case "packOwned":
        return [t("line.pack"), t("line.packOwned")];
      case "single":
        return [t("line.single"), money(l.cents)];
      case "unlockIncluded":
        return [t("line.single"), t("line.unlockIncluded", { left: l.left, limit: l.limit })];
      case "credit":
        return [t("line.single"), t("line.credit", { credits: l.credits })];
    }
  };
  const part = (which: "ongoing" | "once") => (
    <dl className="flex flex-col gap-2">
      {plan.lines
        .filter((l) => l.part === which)
        .map((l) => {
          const [k, v] = row(l);
          return (
            <div key={`${l.key}-${k}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-[0.875rem]">
              <dt className="min-w-0 [overflow-wrap:anywhere]">{k}</dt>
              <dd className="min-w-0 font-semibold [overflow-wrap:anywhere] sm:text-end">{v}</dd>
            </div>
          );
        })}
    </dl>
  );
  const starter = plan.lines.find((l): l is Extract<KitLine, { key: "starter" }> => l.key === "starter");
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
        <span className="text-micro text-muted-foreground uppercase">{t("ongoing")}</span>
        {part("ongoing")}
        <p className="text-caption text-muted-foreground">{model === "dynamic" ? t("ongoingNote") : t("ongoingStatic")}</p>
      </div>
      <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
        <span className="text-micro text-muted-foreground uppercase">{t("once")}</span>
        {part("once")}
        <p className="text-caption text-muted-foreground">{t("onceNote")}</p>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border pt-3">
        <span className="text-[0.9375rem] font-semibold">{starter ? t("dueMonthly", { price: money(starter.cents) }) : t("due")}</span>
        <b className="text-h2">{money(plan.dueCents)}</b>
      </div>
    </div>
  );
}
