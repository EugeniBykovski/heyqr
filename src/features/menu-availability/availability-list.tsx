"use client";

import { CheckIcon, CircleAlertIcon, LoaderCircleIcon, RotateCwIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { formatHostedPrice, type HostedCurrency } from "@/entities/qr";
import { dishAvailabilityAction, setDishAvailabilityAction } from "@/server/actions/availability";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";

export type AvailabilityItem = {
  id: string;
  name: string;
  price: string;
  section: string;
  menu: string;
  menuName: string;
  soldOut: boolean;
};

type RowState =
  | { kind: "idle" }
  | { kind: "saving"; desired: boolean }
  | { kind: "saved" }
  | { kind: "error"; desired: boolean; reason: "plan" | "failed" };

/**
 * HEY-215 (design MO215-01 … -06): the published menu's dishes with their saved state and one action each: "Sold out" or
 * "Return to menu". A tap sends the dish's desired state; the button is disabled while it saves; a saved change is live
 * on the next scan. If a save fails or its answer is lost, the list reloads the saved state from the server, shows it,
 * and offers to retry the intended action (the same desired state, so a retry can't flip it back).
 */
export function AvailabilityList({
  qrCodeId,
  dishes,
  currency,
}: {
  qrCodeId: string;
  dishes: AvailabilityItem[];
  currency: HostedCurrency;
}) {
  const t = useTranslations("qr.availability");
  const locale = useLocale();
  const [saved, setSaved] = useState<Record<string, boolean>>(() => Object.fromEntries(dishes.map((d) => [d.id, d.soldOut])));
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [announce, setAnnounce] = useState("");
  const setRow = (id: string, s: RowState) => setRows((r) => ({ ...r, [id]: s }));
  // Synchronous lock: a double tap inside one frame (before React re-renders the disabled button) can't send twice.
  const inFlight = useRef(new Set<string>());

  const reconcile = async () => {
    const r = await dishAvailabilityAction(qrCodeId).catch(() => null);
    if (r?.ok) {
      const sold = new Set(r.data.soldOut);
      const next = Object.fromEntries(dishes.map((d) => [d.id, sold.has(d.id)]));
      setSaved(next);
      return next;
    }
    return null;
  };

  const apply = async (d: AvailabilityItem, desired: boolean) => {
    if (inFlight.current.has(d.id)) return; // a second tap while saving does nothing
    inFlight.current.add(d.id);
    setRow(d.id, { kind: "saving", desired });
    try {
      await save(d, desired);
    } finally {
      inFlight.current.delete(d.id);
    }
  };

  const save = async (d: AvailabilityItem, desired: boolean) => {
    const r = await setDishAvailabilityAction(qrCodeId, d.id, desired).catch(() => null);
    if (r?.ok) {
      setSaved((s) => ({ ...s, [d.id]: r.data.soldOut }));
      setRow(d.id, { kind: "saved" });
      setAnnounce(t(r.data.soldOut ? "doneSoldOut" : "doneBack", { dish: d.name }));
      return;
    }
    // Failed, or the answer never came: the server's saved state decides what is shown.
    const truth = await reconcile();
    if (truth && truth[d.id] === desired) {
      setRow(d.id, { kind: "saved" });
      setAnnounce(t(desired ? "doneSoldOut" : "doneBack", { dish: d.name }));
      return;
    }
    setRow(d.id, { kind: "error", desired, reason: r && !r.ok && r.error === "plan_required" ? "plan" : "failed" });
    setAnnounce(t("failed", { dish: d.name }));
  };

  const soldNow = dishes.filter((d) => saved[d.id]);
  const groups = new Map<string, { menuName: string; section: string; items: AvailabilityItem[] }>();
  for (const d of dishes) {
    if (saved[d.id]) continue;
    const key = `${d.menu}|${d.section}`;
    const g = groups.get(key) ?? { menuName: d.menuName, section: d.section, items: [] };
    g.items.push(d);
    groups.set(key, g);
  }
  const multiMenu = new Set(dishes.map((d) => d.menu)).size > 1;

  const row = (d: AvailabilityItem) => {
    const s = rows[d.id] ?? { kind: "idle" };
    const isSold = Boolean(saved[d.id]);
    const saving = s.kind === "saving";
    const price = d.price.trim() ? formatHostedPrice(d.price, currency, locale) : "";
    return (
      <li
        key={d.id}
        data-dish={d.id}
        className={cn("flex flex-col gap-2 rounded-xl border border-border bg-surface p-3", isSold && "bg-warning-soft/40")}
      >
        <div className="flex items-center gap-3">
          <span className="flex min-w-0 flex-1 flex-col">
            <b className={cn("[overflow-wrap:anywhere]", isSold && "text-secondary-foreground line-through")}>{d.name || t("unnamed")}</b>
            <span className="text-caption text-muted-foreground">
              {[multiMenu ? d.menuName : "", d.section].filter(Boolean).join(" · ")}
              {price ? (
                <>
                  {multiMenu || d.section ? " · " : null}
                  <bdi dir="ltr">{price}</bdi>
                </>
              ) : null}
            </span>
          </span>
          <Button
            variant={isSold ? "primary" : "secondary"}
            className="h-12 min-h-12 shrink-0 px-4"
            disabled={saving}
            aria-busy={saving || undefined}
            aria-label={t(isSold ? "backLabel" : "soldOutLabel", { dish: d.name })}
            onClick={() => void apply(d, !isSold)}
          >
            {saving ? <LoaderCircleIcon aria-hidden className="animate-spin" /> : null}
            {saving ? t("saving") : t(isSold ? "backDish" : "soldOut")}
          </Button>
        </div>
        {s.kind === "saved" ? (
          <p className="flex items-center gap-1.5 text-caption text-success">
            <CheckIcon aria-hidden className="size-3.5" />
            {t(isSold ? "savedSoldOut" : "savedBack")}
          </p>
        ) : null}
        {s.kind === "error" ? (
          <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg bg-danger-soft px-3 py-2 text-caption text-danger">
            <CircleAlertIcon aria-hidden className="size-4 shrink-0" />
            {/* A real basis: on a phone Retry wraps to its own line instead of squeezing the message (MO215-04). */}
            <span className="min-w-0 flex-[1_1_12rem]">
              {s.reason === "plan" ? t("planRequired") : t("error", { state: t(isSold ? "stateSoldOut" : "stateOn") })}
            </span>
            {s.reason === "failed" ? (
              <Button size="sm" variant="secondary" onClick={() => void apply(d, s.desired)}>
                <RotateCwIcon aria-hidden />
                {t(s.desired ? "retrySoldOut" : "retryBack")}
              </Button>
            ) : null}
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <p aria-live="polite" className="sr-only">
        {announce}
      </p>
      {soldNow.length ? (
        <section aria-labelledby="sold-now" className="flex flex-col gap-2 rounded-2xl bg-warning-soft p-3 sm:p-4">
          <h2 id="sold-now" className="flex items-center gap-2 text-label">
            {t("soldNow")} <Badge variant="warning">{soldNow.length}</Badge>
          </h2>
          <ul className="flex flex-col gap-2">{soldNow.map(row)}</ul>
        </section>
      ) : (
        <p className="rounded-xl bg-subtle p-3 text-caption text-secondary-foreground">{t("noneSold")}</p>
      )}
      {[...groups.values()].map((g) => (
        <section key={`${g.menuName}-${g.section}`} className="flex flex-col gap-2">
          <h2 className="text-micro font-semibold tracking-wide text-muted-foreground uppercase">
            {multiMenu ? `${g.menuName} · ${g.section}` : g.section}
          </h2>
          <ul className="flex flex-col gap-2">{g.items.map(row)}</ul>
        </section>
      ))}
    </div>
  );
}
