import { CheckIcon, InfoIcon, TriangleAlertIcon } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { KitCheckout, KitModelSwitch } from "@/features/cafe-kit";
import { Link } from "@/i18n/navigation";
import { reachStep } from "@/server/cafe-kit/kit";
import { kitPlan } from "@/server/cafe-kit/service";
import { getCurrency } from "@/server/currency";
import { db } from "@/server/db";
import { formatMoney, priceSheet } from "@/shared/config/catalog";
import { Button } from "@/shared/ui/button";
import { KitHeader, KitPriceSummary, mmSize } from "@/widgets/cafe-kit";
import { TestChip } from "@/widgets/cafe-kit/piece-card";
import { destinationLabel } from "../../destination-label";
import { kitPage, one } from "../../kit-page";
import { CheckoutTerms } from "@/features/checkout";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("cafeKit");
  return { title: `${t("steps.review")} · ${t("meta.title")}`, robots: { index: false } };
}

/**
 * Design HEY-211 · 11–13 and PR-10–12 "Before checkout": the three pieces with finished size, size with bleed and their
 * phone tests; the files; Dynamic or Static (an external link only); the ongoing plan and the one-time Print Pack as
 * separate lines from the server's checkout plan; then checkout, the included path, or "Already purchased".
 */
export default async function KitReviewPage({ params, searchParams }: PageProps<"/[locale]/cafe-kit/[kit]/review">) {
  const query = await searchParams;
  const { kit, user, qr, pieces, hosted, destination } = await kitPage(params, "review", query);
  await reachStep(db, user.id, kit.id, "review");
  const [t, currency] = await Promise.all([getTranslations("cafeKit.review"), getCurrency()]);
  const sheet = priceSheet(currency);
  const { plan, account } = await kitPlan(user.id, qr, currency, "plan");
  const dest = await destinationLabel(qr, hosted, destination);
  const canSwitch = kit.path === "link" && !qr.shortCode && qr.status === "draft" && !qr.purchasedAt && !qr.printPackAt;
  const files = ["pdf", "svg", "png", "spec"] as const;
  const cancelled = one(query.checkout) === "cancelled";
  const rows = await Promise.all(
    pieces.map(async (p) => ({
      ...p,
      finishedText: await mmSize(p.finished.width, p.finished.height),
      bleedText: await mmSize(p.withBleed.width, p.withBleed.height),
    })),
  );

  return (
    <div className="mx-auto flex w-full max-w-wide flex-col gap-8 px-4 py-8 sm:px-6">
      <KitHeader
        path={kit.path}
        step="review"
        reached="review"
        kitId={kit.id}
        backHref={`/cafe-kit/${kit.id}/preview`}
        kicker={t("kicker")}
        title={t("title")}
        lead={t("lead")}
      >
        {cancelled ? (
          <p role="status" className="max-w-measure rounded-lg bg-warning-soft p-3.5 text-[0.875rem]">
            {t("cancelled")}
          </p>
        ) : null}
      </KitHeader>

      <div className="grid min-w-0 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,25rem)]">
        <div className="flex min-w-0 flex-col gap-6">
          <section aria-labelledby="kit-rev-pieces" className="flex flex-col gap-3">
            <h2 id="kit-rev-pieces" className="sr-only">
              {t("piece")}
            </h2>
            {/* Phones: one card per piece (every column stays visible); wider screens: the review table. */}
            <ul className="flex flex-col gap-2 sm:hidden">
              {rows.map((p) => (
                <li key={p.piece} className="flex flex-col gap-1.5 rounded-xl border border-border bg-surface p-3 text-[0.875rem]">
                  <b>{p.name}</b>
                  <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
                    <dt className="text-secondary-foreground">{t("finished")}</dt>
                    <dd>{p.finishedText}</dd>
                    <dt className="text-secondary-foreground">{t("withBleed")}</dt>
                    <dd>{p.bleedText}</dd>
                    <dt className="text-secondary-foreground">{t("test")}</dt>
                    <dd>
                      <TestChip test={p.test} />
                    </dd>
                  </dl>
                </li>
              ))}
            </ul>
            <div className="overflow-x-auto rounded-xl border border-border max-sm:hidden">
              <table className="w-full text-start text-[0.875rem]">
                <thead className="bg-subtle text-caption text-secondary-foreground">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-start font-semibold">
                      {t("piece")}
                    </th>
                    <th scope="col" className="px-3 py-2 text-start font-semibold">
                      {t("finished")}
                    </th>
                    <th scope="col" className="px-3 py-2 text-start font-semibold">
                      {t("withBleed")}
                    </th>
                    <th scope="col" className="px-3 py-2 text-start font-semibold">
                      {t("test")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((p) => (
                    <tr key={p.piece}>
                      <th scope="row" className="px-3 py-2.5 text-start font-semibold">
                        {p.name}
                      </th>
                      <td className="px-3 py-2.5">{p.finishedText}</td>
                      <td className="px-3 py-2.5">{p.bleedText}</td>
                      <td className="px-3 py-2.5">
                        <TestChip test={p.test} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-caption text-secondary-foreground">
              <b>{t("dest")}:</b> <bdi className="[overflow-wrap:anywhere]">{dest}</bdi>
            </p>
          </section>

          <section aria-labelledby="kit-rev-files" className="flex flex-col gap-3">
            <h2 id="kit-rev-files" className="text-label">
              {t("files", { count: 10 })}
            </h2>
            <ul className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">
              {files.map((f) => (
                <li key={f} className="flex items-start gap-2.5 rounded-lg border border-border bg-surface p-3">
                  <CheckIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
                  <span className="flex min-w-0 flex-col">
                    <b className="text-[0.875rem]">{t(`file.${f}`)}</b>
                    <span className="text-caption text-secondary-foreground">{t(`file.${f}Text`)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <aside
          aria-labelledby="kit-rev-price"
          className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-surface p-5 shadow-1 lg:sticky lg:top-24"
        >
          <h2 id="kit-rev-price" className="text-h3">
            {t("code")}
          </h2>
          {canSwitch ? <KitModelSwitch kitId={kit.id} model={qr.model} /> : null}
          {hosted ? <p className="text-caption text-secondary-foreground">{t("hostedDynamic")}</p> : null}
          {qr.model === "dynamic" && !account.plan && plan.kind !== "owned" ? (
            <div className="flex items-start gap-2 rounded-lg bg-info-soft p-3 text-caption">
              <InfoIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>
                <b>{t("dynReq")}.</b>{" "}
                {t("dynReqText", { starter: formatMoney(sheet.starter, currency), studio: formatMoney(sheet.studio, currency) })}
              </span>
            </div>
          ) : null}
          {qr.model === "static" ? <p className="rounded-lg bg-warning-soft p-3 text-caption">{t("staticNote")}</p> : null}
          <KitPriceSummary plan={plan} currency={currency} model={qr.model} />

          {plan.kind === "owned" ? (
            <div className="flex flex-col gap-2">
              <p className="text-[0.875rem]">
                <b>{t("owned")}.</b> {t("ownedText")}
              </p>
              <Button asChild variant="primary">
                <Link href={`/cafe-kit/${kit.id}/done`}>{t("downloadAgain")}</Link>
              </Button>
            </div>
          ) : plan.kind === "blocked" ? (
            <div className="flex flex-col gap-3 rounded-lg bg-warning-soft p-3">
              <p className="flex items-start gap-2 text-[0.875rem]">
                <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span>
                  <b>
                    {t("limit", { limit: account.plan?.dynamic.limit ?? 0, plan: account.plan?.id === "studio" ? "Studio" : "Starter" })}.
                  </b>{" "}
                  {t("limitText")}
                </span>
              </p>
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm">
                  <Link href="/dashboard">{t("freeSlots")}</Link>
                </Button>
                {account.plan?.id !== "studio" ? (
                  <Button asChild size="sm" variant="ghost">
                    <Link href="/dashboard/billing">{t("upgrade")}</Link>
                  </Button>
                ) : null}
              </div>
            </div>
          ) : (
            <KitCheckout
              kitId={kit.id}
              label={plan.dueCents > 0 ? t("checkout") : t("confirm")}
              trial={plan.trialOffered ? { title: t("trialChoice"), text: t("trialChoiceText"), action: t("trialAction") } : undefined}
            />
          )}
          {plan.kind === "ready" && plan.dueCents > 0 ? <CheckoutTerms /> : null}
          <Link href="/pricing#print-pack" className="text-caption font-semibold text-accent-text underline">
            {t("pricing")}
          </Link>
        </aside>
      </div>
    </div>
  );
}
