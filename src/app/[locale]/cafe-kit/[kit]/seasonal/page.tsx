import { CheckIcon, CircleAlertIcon, CircleCheckIcon, InfoIcon, LoaderCircleIcon } from "lucide-react";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { isKitSeason, KIT_SEASONS, type KitSeason } from "@/entities/cafe-kit";
import { QrPreview } from "@/entities/qr";
import { RefreshWhilePending, RevisionDownload, SeasonalApply } from "@/features/cafe-kit";
import { Link } from "@/i18n/navigation";
import { canDownloadPrintPack } from "@/server/billing/entitlements";
import { kitPlan } from "@/server/cafe-kit/service";
import { kitRevision, totalScans } from "@/server/cafe-kit/revisions";
import { kitHistory, previewSeason } from "@/server/cafe-kit/seasonal";
import { getCurrency } from "@/server/currency";
import { db } from "@/server/db";
import { formatMoney } from "@/shared/config/catalog";
import { cn } from "@/shared/lib/utils";
import { KitHeader, KitPriceSummary, mmNumber } from "@/widgets/cafe-kit";
import { destinationLabel } from "../../destination-label";
import { kitPage, one } from "../../kit-page";
import { CheckoutTerms } from "@/features/checkout";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("cafeKit.seasonal");
  return { title: t("title"), robots: { index: false } };
}

/** "https://hqr.to/fErn1" → "hqr.to/fErn1": how a printed link reads. */
const shown = (url: string) => url.replace(/^https?:\/\//, "");

/**
 * Design HEY-218 · 1–2 and PR-17–19 "Seasonal designs": a ready-made seasonal look for the kit's three pieces, shown
 * before and after at the pieces' own sizes with the scan check of every piece for every link it prints (the kit's
 * code and each placement's own code), the files it makes and what it costs under the kit's existing checkout plan (no
 * seasonal surcharge). Choosing a season is a preview: nothing is saved until Apply, which keeps the current design in
 * the layout history with its files.
 */
export default async function KitSeasonalPage({ params, searchParams }: PageProps<"/[locale]/cafe-kit/[kit]/seasonal">) {
  const query = await searchParams;
  const loaded = await kitPage(params, "seasonal", query);
  const { kit, user, qr, hosted, destination, locale } = loaded;
  const [t, tk, tp, format, n] = await Promise.all([
    getTranslations("cafeKit.seasonal"),
    getTranslations("cafeKit"),
    getTranslations("print"),
    getFormatter(),
    mmNumber(),
  ]);
  const requested = one(query.season);
  const season: KitSeason = isKitSeason(requested) ? requested : "winter";
  const seasonName = t(`seasons.${season}`);
  const currency = await getCurrency();
  const history = await kitHistory(user.id, kit.id, qr);
  const current = history.find((h) => h.current) ?? null;
  const applied = current?.label === season;
  // Applied: compare with the design the season replaced (the revision just before it).
  const replacedEntry = applied && current ? (history[history.indexOf(current) + 1] ?? null) : null;
  const [preview, owned, { plan }, dest] = await Promise.all([
    replacedEntry
      ? kitRevision(db, user.id, kit.id, replacedEntry.number).then((r) => previewSeason(user.id, loaded, season, locale, r))
      : previewSeason(user.id, loaded, season, locale),
    canDownloadPrintPack(user.id, qr),
    kitPlan(user.id, qr, currency),
    destinationLabel(qr, hosted, destination),
  ]);
  const links = preview?.links ?? [];
  const scans = await totalScans(
    db,
    user.id,
    links.map((l) => l.qrCodeId),
  );
  const placements = links.slice(1);
  const checkout = one(query.checkout);
  const paidPending = checkout === "success" && !owned;
  const date = (d: Date) => format.dateTime(d, { dateStyle: "medium" });
  const labelOf = (label: string) => t(`labels.${label as "launch"}`);
  // Design PR-18 / PR-19: when the Print Pack is the only thing due, one cost row says it (the price once, or the plan
  // allowance it uses); anything more (a plan to start, a trial) keeps the kit's full checkout summary.
  const onlyPack =
    plan.kind === "ready" &&
    plan.lines.every((l) => (l.part === "once" ? l.key === "pack" || l.key === "packIncluded" : l.key === "plan" && !l.adds));
  const pack = onlyPack ? (plan.lines.find((l) => l.key === "pack") ?? null) : null;
  const included = onlyPack ? (plan.lines.find((l) => l.key === "packIncluded") ?? null) : null;
  const planLine = plan.lines.find((l) => l.key === "plan");
  const filesCost =
    pack?.key === "pack"
      ? t("costPack", { price: formatMoney(pack.cents, currency) })
      : included?.key === "packIncluded" && planLine?.key === "plan"
        ? t("costAllowance", { n: included.limit - included.left + 1, limit: included.limit, plan: tp(`plan.${planLine.plan}`) })
        : null;
  const beforeName = replacedEntry ? t("rev", { label: labelOf(replacedEntry.label), n: replacedEntry.number }) : t("now");

  return (
    <div className="mx-auto flex w-full max-w-wide flex-col gap-8 px-4 py-8 sm:px-6">
      <KitHeader
        path={kit.path}
        step="review"
        reached="done"
        kitId={kit.id}
        backHref={`/cafe-kit/${kit.id}/done`}
        kicker={tk("kicker")}
        title={t("title")}
        lead={t("lead")}
      >
        {checkout === "cancelled" ? (
          <p role="status" className="rounded-lg bg-warning-soft p-3 text-caption">
            {t("cancelled")}
          </p>
        ) : null}
        {paidPending ? (
          <p role="status" className="flex items-center gap-2 rounded-lg bg-info-soft p-3 text-caption">
            <RefreshWhilePending />
            <LoaderCircleIcon aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />
            {t("paid")}
          </p>
        ) : null}
      </KitHeader>

      <section aria-labelledby="sea-title" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="sea-title" className="text-h2">
            {seasonName}
          </h2>
          <nav aria-label={t("season")} className="flex flex-wrap gap-1.5 rounded-full bg-subtle p-1">
            {KIT_SEASONS.map((s) => (
              <Link
                key={s}
                href={`/cafe-kit/${kit.id}/seasonal?season=${s}`}
                aria-current={s === season ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-full px-4 text-[0.875rem] font-semibold",
                  s === season ? "bg-surface shadow-1" : "text-secondary-foreground hover:text-foreground",
                )}
              >
                {t(`seasons.${s}`)}
              </Link>
            ))}
          </nav>
        </div>
        {!applied ? (
          <p className="flex items-start gap-2 text-caption text-secondary-foreground">
            <InfoIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
            {t("previewNote")}
          </p>
        ) : null}
        <p className="rounded-xl border border-border bg-surface p-4 text-[0.875rem] [overflow-wrap:anywhere]">
          <b>{t("keeps")}</b>{" "}
          {[
            t("keepsLinks", { count: links.length, links: links.map((l) => shown(l.value)).join(", ") }),
            hosted ? t("keepsMenu") : t("keepsDest", { dest }),
            ...(placements.length ? [t("keepsPlacements", { names: placements.map((p) => p.name).join(", ") })] : []),
            t("keepsScans", { count: scans }),
          ].join(" · ")}
        </p>

        <ul className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-3">
          {(preview?.pieces ?? []).map((p) => {
            const failed = p.checks.filter((c) => !c.ok);
            return (
              <li key={p.piece} className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-surface p-4 shadow-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-h3 [overflow-wrap:anywhere]">{p.name}</h3>
                  <span className="text-caption text-secondary-foreground">
                    {t(p.sameSize ? "dims" : "dimsChanged", { w: n(p.finished.width), h: n(p.finished.height) })}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <figure className="flex min-w-0 flex-col gap-1.5">
                    <div className="grid aspect-square place-items-center rounded-xl bg-stage p-2">
                      <QrPreview
                        layout={p.before}
                        value={links[0]?.value ?? ""}
                        label={`${p.name} · ${beforeName}`}
                        className="size-full"
                      />
                    </div>
                    <figcaption className="text-caption text-muted-foreground">{beforeName}</figcaption>
                  </figure>
                  <figure className="flex min-w-0 flex-col gap-1.5">
                    <div className="grid aspect-square place-items-center rounded-xl bg-stage p-2">
                      <QrPreview layout={p.after} value={links[0]?.value ?? ""} label={`${p.name} · ${seasonName}`} className="size-full" />
                    </div>
                    <figcaption className="text-caption font-semibold">{seasonName}</figcaption>
                  </figure>
                </div>
                {failed.length === 0 ? (
                  <span className="inline-flex max-w-full items-start gap-1 rounded-full bg-success-soft px-2 py-0.5 text-caption font-semibold text-success">
                    <CircleCheckIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                    <span className="[overflow-wrap:anywhere]">
                      {p.checks.length === 1
                        ? t("checkOk", { link: shown(p.checks[0]?.link.value ?? "") })
                        : t("checkOkMany", { count: p.checks.length })}
                      {" · "}
                      {t("contrast", { ratio: format.number(p.contrast, { maximumFractionDigits: 1 }) })}
                    </span>
                  </span>
                ) : (
                  <ul className="flex flex-col gap-1">
                    {failed.map((c) => (
                      <li
                        key={c.link.qrCodeId}
                        className="inline-flex items-start gap-1 rounded-lg bg-danger-soft px-2 py-1 text-caption font-semibold text-danger"
                      >
                        <CircleAlertIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                        <span className="[overflow-wrap:anywhere]">{t("checkBad", { link: shown(c.link.value) })}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {p.checks.length > 1 && failed.length === 0 ? (
                  <details className="text-caption text-secondary-foreground">
                    <summary className="min-h-9 cursor-pointer content-center font-semibold">{t("checksTitle")}</summary>
                    <ul className="flex flex-col gap-0.5 pt-1">
                      {p.checks.map((c) => (
                        <li key={c.link.qrCodeId} className="flex items-start gap-1 [overflow-wrap:anywhere]">
                          <CheckIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-success" />
                          {c.link.name ? `${c.link.name} · ` : ""}
                          {shown(c.link.value)}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>

      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
        <section aria-labelledby="sea-files" className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-5">
          <h2 id="sea-files" className="text-label">
            {t("files", { season: seasonName })}
          </h2>
          <ul className="flex flex-col gap-2 text-[0.875rem]">
            {[
              t("filePdf"),
              t("fileSvg"),
              t("fileSpec"),
              ...(placements.length ? [t("filePlacements", { count: placements.length })] : []),
            ].map((f) => (
              <li key={f} className="flex items-start gap-2">
                <CheckIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
                <span className="[overflow-wrap:anywhere]">{f}</span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="sea-cost" className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5 shadow-1">
          <h2 id="sea-cost" className="text-label">
            {t("cost")}
          </h2>
          <dl className="flex flex-col gap-2 text-[0.875rem]">
            <div className="flex flex-wrap justify-between gap-x-4 gap-y-0.5">
              <dt>{t("costArtwork")}</dt>
              <dd className="font-semibold">{t("noSurcharge")}</dd>
            </div>
            {owned || filesCost ? (
              <div className="flex flex-wrap justify-between gap-x-4 gap-y-0.5">
                <dt>{t("costFiles")}</dt>
                <dd className="font-semibold">{owned ? t("covered") : filesCost}</dd>
              </div>
            ) : null}
            <div className="flex flex-wrap justify-between gap-x-4 gap-y-0.5">
              <dt>{t("costKept")}</dt>
              <dd className="font-semibold [overflow-wrap:anywhere]">
                {t("kept", { link: shown(links[0]?.value ?? "") })} · {t("keepsScans", { count: scans })}
              </dd>
            </div>
          </dl>
          {!owned && plan.kind !== "owned" && !filesCost ? (
            <>
              <p className="text-caption text-secondary-foreground">{t("notOwned")}</p>
              <KitPriceSummary plan={plan} currency={currency} model={qr.model} />
            </>
          ) : null}
          {applied ? (
            <div className="flex flex-col items-start gap-2">
              <p className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-1 text-caption font-semibold text-success">
                <CircleCheckIcon aria-hidden className="size-3.5" />
                {t("applied", { season: seasonName })} · {t("appliedNote")}
              </p>
              {owned && current ? (
                <RevisionDownload
                  kitId={kit.id}
                  number={current.number}
                  label={t("downloadRevision", { season: seasonName })}
                  variant="primary"
                />
              ) : !owned && !paidPending && plan.kind !== "blocked" ? (
                // Applied, not paid yet (checkout cancelled or abandoned): the same season again is no new revision,
                // so this only starts the checkout for its files.
                <>
                  <SeasonalApply
                    kitId={kit.id}
                    season={season}
                    label={seasonName}
                    owned={false}
                    pay={plan.kind === "ready" && plan.dueCents > 0}
                    cta={tk("review.checkout")}
                  />
                  {plan.kind === "ready" && plan.dueCents > 0 ? <CheckoutTerms /> : null}
                </>
              ) : null}
            </div>
          ) : plan.kind === "blocked" ? (
            <Link href={`/cafe-kit/${kit.id}/review`} className="text-[0.875rem] font-semibold text-accent-text underline">
              {tk("review.freeSlots")}
            </Link>
          ) : preview?.ok ? (
            <>
              <SeasonalApply
                kitId={kit.id}
                season={season}
                label={seasonName}
                owned={owned}
                pay={plan.kind === "ready" && plan.dueCents > 0}
                cta={
                  pack
                    ? t("payPrice", { season: seasonName, price: formatMoney(pack.cents, currency) })
                    : plan.kind === "ready" && plan.dueCents > 0
                      ? undefined
                      : t("export", { season: seasonName })
                }
              />
              {plan.kind === "ready" && plan.dueCents > 0 ? <CheckoutTerms /> : null}
            </>
          ) : null}
          {owned && !applied && current ? (
            <RevisionDownload kitId={kit.id} number={current.number} label={t("downloadCurrent")} />
          ) : owned && !applied && !current ? (
            <Link href={`/cafe-kit/${kit.id}/done`} className="text-[0.875rem] font-semibold text-accent-text underline">
              {t("downloadCurrent")}
            </Link>
          ) : null}
        </section>
      </div>

      <section aria-labelledby="sea-history" className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-5">
        <h2 id="sea-history" className="text-label">
          {t("historyTitle")}
        </h2>
        {history.length === 0 ? <p className="text-caption text-secondary-foreground">{t("historyEmpty")}</p> : null}
        {history.length > 0 && !current ? <p className="text-caption text-secondary-foreground">{t("historyEdited")}</p> : null}
        <ul className="flex flex-col divide-y divide-border">
          {history.map((h, i) => {
            const name = t("rev", { label: labelOf(h.label), n: h.number });
            const chip = h.current ? "current" : current && i === history.indexOf(current) + 1 ? "previous" : "archived";
            return (
              <li key={h.number} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="flex min-w-0 flex-col">
                  <b className="[overflow-wrap:anywhere]">{name}</b>
                  <span className="text-caption text-muted-foreground">
                    {h.until ? t("range", { from: date(h.createdAt), to: date(h.until) }) : t("from", { date: date(h.createdAt) })}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-caption font-semibold",
                      chip === "current" ? "bg-success-soft text-success" : "bg-subtle text-secondary-foreground",
                    )}
                  >
                    {t(`chip.${chip}`)}
                  </span>
                  {owned ? (
                    <RevisionDownload
                      kitId={kit.id}
                      number={h.number}
                      label={t("filesButton")}
                      accessibleLabel={t("filesLabel", { name })}
                    />
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
