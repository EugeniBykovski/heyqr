"use client";

import { ArrowRightIcon, LockIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { useRouter } from "@/i18n/navigation";
import { checkoutKitAction, setKitModelAction } from "@/server/actions/cafe-kit";
import { Button } from "@/shared/ui/button";
import { Segmented } from "@/shared/ui/segmented";

/** Review "Code: Dynamic · recommended | Static" (external menu links only, before the code is live or bought). */
export function KitModelSwitch({ kitId, model, disabled }: { kitId: string; model: "static" | "dynamic"; disabled?: boolean }) {
  const t = useTranslations("cafeKit.review");
  const router = useRouter();
  const [value, setValue] = useState(model);
  const [, start] = useTransition();
  return (
    <Segmented
      label={t("code")}
      value={value}
      options={[
        { value: "dynamic", label: t("dynamic"), disabled },
        { value: "static", label: t("static"), disabled },
      ]}
      onChange={(next) => {
        if (next === value) return;
        setValue(next);
        start(async () => {
          const r = await setKitModelAction({ kitId, model: next }).catch(() => null);
          if (!r?.ok) setValue(value);
          router.refresh();
        });
      }}
    />
  );
}

type Errors = "limit" | "processing" | "not_offered" | "failed";

/**
 * Review "Continue to checkout" / "Confirm and export" (design HEY-211 · 11, PR-10–12). The server decides and runs
 * the steps; a payment goes to Stripe (and comes back to the kit), everything else finishes here. One request at a
 * time: the button stays busy until the answer, so a double click starts nothing twice.
 */
export function KitCheckout({
  kitId,
  label,
  trial,
  then,
  onDone,
}: {
  kitId: string;
  label: string;
  /** HEY-218: a seasonal reprint's checkout returns to the seasonal page; without a payment, onDone runs instead. */
  then?: "seasonal";
  onDone?: () => void;
  /** The Starter trial offered as the other way to go live (no card). */
  trial?: { title: string; text: string; action: string };
}) {
  const t = useTranslations("cafeKit.review");
  const locale = useLocale();
  const router = useRouter();
  const [error, setError] = useState<Errors | null>(null);
  const [pending, start] = useTransition();
  const [which, setWhich] = useState<"plan" | "trial">("plan");
  const go = (option: "plan" | "trial") =>
    start(async () => {
      setWhich(option);
      setError(null);
      const r = await checkoutKitAction({ kitId, option, locale, then }).catch(() => null);
      if (!r?.ok) {
        const e = r?.error;
        setError(e === "limit" || e === "processing" || e === "not_offered" ? e : "failed");
        return;
      }
      if (r.data.next === "stripe") window.location.assign(r.data.url);
      else if (onDone) onDone();
      else router.push(`/cafe-kit/${kitId}/done`);
    });
  return (
    <div className="flex flex-col gap-3">
      <Button
        variant="primary"
        size="lg"
        loading={pending && which === "plan"}
        loadingText={label}
        disabled={pending}
        onClick={() => go("plan")}
      >
        <LockIcon aria-hidden />
        {label}
        <ArrowRightIcon aria-hidden className="rtl:-scale-x-100" />
      </Button>
      {trial ? (
        <div className="flex flex-col items-start gap-1.5 rounded-lg border border-border p-3">
          <b className="text-[0.875rem]">{trial.title}</b>
          <span className="text-caption text-secondary-foreground">{trial.text}</span>
          <Button
            size="sm"
            loading={pending && which === "trial"}
            loadingText={trial.action}
            disabled={pending}
            onClick={() => go("trial")}
          >
            {trial.action}
          </Button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="rounded-lg bg-danger-soft p-3 text-caption text-danger">
          {t(`error.${error}`)}
        </p>
      ) : null}
      <p className="text-caption text-muted-foreground">{t("stripe")}</p>
    </div>
  );
}
