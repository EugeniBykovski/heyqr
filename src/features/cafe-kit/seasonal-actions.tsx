"use client";

import { DownloadIcon, LeafIcon, RotateCcwIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { useRouter } from "@/i18n/navigation";
import { applySeasonAction, checkoutKitAction } from "@/server/actions/cafe-kit";
import { Button } from "@/shared/ui/button";

type DownloadState = "idle" | "preparing" | "failed";

/**
 * Gets one revision's ZIP: the server prepares (renders and stores it once, rechecking the entitlement), then the
 * browser downloads it. A failure changes nothing: the earlier files stay listed and the same request can be retried.
 */
async function downloadRevision(kitId: string, number: number, locale: string) {
  const href = `/api/cafe-kit/${encodeURIComponent(kitId)}/revisions/${number}/zip?locale=${encodeURIComponent(locale)}`;
  const ready = await fetch(`${href}&prepare=1`, { cache: "no-store" }).catch(() => null);
  if (!ready?.ok) throw new Error("prepare_failed");
  // A file, not a page: a download link keeps this page (and its history) where it is.
  const a = document.createElement("a");
  a.href = href;
  a.download = "";
  document.body.append(a);
  a.click();
  a.remove();
}

/** Design HEY-218 · 2 "Files": one revision's files, with its preparing, failed and retry states. */
export function RevisionDownload({
  kitId,
  number,
  label,
  accessibleLabel,
  variant = "ghost",
}: {
  kitId: string;
  number: number;
  label: string;
  accessibleLabel?: string;
  variant?: "ghost" | "primary" | "secondary";
}) {
  const t = useTranslations("cafeKit.seasonal");
  const locale = useLocale();
  const [state, setState] = useState<DownloadState>("idle");
  const go = async () => {
    setState("preparing");
    try {
      await downloadRevision(kitId, number, locale);
      setState("idle");
    } catch {
      setState("failed");
    }
  };
  return (
    <span className="flex flex-col items-start gap-1.5">
      <Button
        size="sm"
        variant={variant}
        loading={state === "preparing"}
        loadingText={t("preparing")}
        aria-label={accessibleLabel}
        onClick={() => void go()}
      >
        {state === "failed" ? <RotateCcwIcon aria-hidden /> : <DownloadIcon aria-hidden />}
        {state === "failed" ? t("retry") : label}
      </Button>
      {state === "failed" ? (
        <span role="alert" className="text-caption text-danger">
          {t("downloadFailed")}
        </span>
      ) : null}
    </span>
  );
}

type ApplyError = "scan_check" | "too_long" | "not_found" | "failed" | "checkout";

/**
 * Design HEY-218 · 1 "Apply" / "Export Winter 2026 files" / "Pay and export": saves the season as a new revision (one
 * request key per page view, so a double click or a retry returns the same revision), then follows the kit's checkout
 * plan: covered → the new files download; a payment → Stripe, back to this page; an allowance → used once, then the
 * files. Nothing is saved when the checks fail.
 */
export function SeasonalApply({
  kitId,
  season,
  label,
  owned,
  pay,
  cta,
}: {
  kitId: string;
  season: "winter" | "spring";
  label: string;
  /** The code's Print Pack covers the files already. */
  owned: boolean;
  /** Export needs the kit's checkout (Print Pack price or allowance, plan if any). */
  pay: boolean;
  /** The button's text when the season is already the kit's design (only the checkout is left). */
  cta?: string;
}) {
  const t = useTranslations("cafeKit.seasonal");
  const locale = useLocale();
  const router = useRouter();
  const [requestKey] = useState(() => `season-${season}-${crypto.randomUUID()}`);
  const [error, setError] = useState<ApplyError | null>(null);
  const [downloadFailed, setDownloadFailed] = useState(false);
  const [pending, start] = useTransition();
  const go = () =>
    start(async () => {
      setError(null);
      setDownloadFailed(false);
      const applied = await applySeasonAction({ kitId, season, requestKey, locale }).catch(() => null);
      if (!applied?.ok) {
        const e = applied?.error;
        setError(e === "scan_check" || e === "too_long" || e === "not_found" ? e : "failed");
        return;
      }
      if (!owned) {
        const r = await checkoutKitAction({ kitId, option: "plan", locale, then: "seasonal" }).catch(() => null);
        if (r?.ok && r.data.next === "stripe") {
          window.location.assign(r.data.url);
          return;
        }
        if (!r?.ok) {
          setError("checkout");
          router.refresh();
          return;
        }
      }
      try {
        await downloadRevision(kitId, applied.data.number, locale);
      } catch {
        setDownloadFailed(true);
      }
      router.refresh();
    });
  return (
    <div className="flex flex-col items-start gap-2">
      <Button variant="primary" size="lg" loading={pending} loadingText={t("applying", { season: label })} onClick={go}>
        <LeafIcon aria-hidden />
        {cta ?? (pay && !owned ? t("pay", { season: label }) : t("export", { season: label }))}
      </Button>
      {error ? (
        <p role="alert" className="rounded-lg bg-danger-soft p-3 text-caption text-danger">
          {t(`error.${error}`)}
        </p>
      ) : null}
      {downloadFailed ? (
        <p role="alert" className="rounded-lg bg-danger-soft p-3 text-caption text-danger">
          {t("downloadFailed")}
        </p>
      ) : null}
    </div>
  );
}
