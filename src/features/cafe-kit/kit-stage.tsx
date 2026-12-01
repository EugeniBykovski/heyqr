"use client";

import type { Layout } from "@heyqr/qr-core";
import { LockIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { QrPreview } from "@/entities/qr";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";

export type StagePiece = { piece: string; name: string; dims: string; layout: Layout };

/** A phone frame with the address guests see (design KitStage · PhonePreview). */
export function KitPhone({
  address,
  label,
  children,
  className,
}: {
  address: string;
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <figure aria-label={label} className={cn("flex w-full flex-col items-center gap-2", className)}>
      <div className="aspect-[9/17] w-full max-w-[17.5rem] rounded-[2.5rem] bg-inverse p-2 shadow-2">
        <div className="flex h-full flex-col overflow-hidden rounded-[2rem] bg-surface">
          <div className="mx-3 mt-3.5 mb-2 flex h-8.5 min-w-0 shrink-0 items-center gap-1.5 rounded-full bg-subtle px-3 text-caption font-semibold">
            <LockIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <bdi dir="ltr" className="truncate">
              {address}
            </bdi>
          </div>
          <div className="min-h-0 flex-1 [scrollbar-width:none] overflow-y-auto">{children}</div>
        </div>
      </div>
    </figure>
  );
}

/**
 * Design KitStage (HEY-211 · 1, Handoff §3): the three pieces as buttons (aria-pressed) that only change the preview,
 * the selected piece drawn with the kit's QR code, and the phone showing what that scan opens. "Scanned from" names
 * the piece, since all three open the same menu.
 */
export function KitStage({
  pieces,
  value,
  phone,
  demo,
}: {
  pieces: StagePiece[];
  /** What the code holds (the short link). */
  value: string;
  phone: ReactNode;
  demo?: boolean;
}) {
  const t = useTranslations("cafeKit.stage");
  const [active, setActive] = useState(0);
  const current = pieces[active] ?? pieces[0];
  if (!current) return null;
  return (
    <div className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-stage p-4 sm:p-5">
      <div role="group" aria-label={t("pieces")} className="grid grid-cols-3 gap-2">
        {pieces.map((p, i) => (
          <button
            key={p.piece}
            type="button"
            aria-pressed={i === active}
            onClick={() => setActive(i)}
            className="flex min-h-11 min-w-0 flex-col items-start gap-0.5 rounded-lg border border-border bg-surface px-2.5 py-2 text-start shadow-control hover:border-border-hover aria-pressed:border-selected-border aria-pressed:bg-selected"
          >
            <span className="text-[0.8125rem] leading-tight font-semibold [overflow-wrap:anywhere]">{p.name}</span>
            <span className="text-micro text-muted-foreground">{p.dims}</span>
          </button>
        ))}
      </div>
      <div className="grid min-w-0 items-center gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,17.5rem)]">
        <div className="flex min-w-0 flex-col items-center gap-2">
          <div className="grid aspect-square w-full max-w-[18rem] place-items-center rounded-xl bg-surface p-4">
            <QrPreview layout={current.layout} value={value} label={t("qr", { piece: current.name })} className="size-full" />
          </div>
          <p
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-center gap-2 text-caption text-secondary-foreground"
          >
            {t("scannedFrom", { piece: current.name })}
            {demo ? <Badge>{t("demo")}</Badge> : null}
          </p>
        </div>
        {phone}
      </div>
    </div>
  );
}
