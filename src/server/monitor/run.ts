import "server-only";
import { randomUUID } from "node:crypto";
import { getTranslations } from "next-intl/server";
import { env } from "@/env";
import { textDirection, type Locale } from "@/i18n/locales";
import { routing } from "@/i18n/routing";
import { shortLinkUrl } from "@/shared/lib/short-link";
import { db } from "../db";
import { sendLinkAlert } from "../email/send";
import { LinkAlertEmail } from "../email/templates/link-alert";
import {
  applyCheck,
  claimDue,
  claimEmails,
  emailContext,
  finishEmail,
  ineligibility,
  releaseIneligible,
  syncMonitors,
  type EmailJob,
} from "./monitor";
import { probeUrl } from "./probe";

/*
 * HEY-209: one scheduled run of destination monitoring (/api/cron/link-monitor, Vercel Cron every 5 minutes). Bounded:
 * due checks are claimed in batches of BATCH and probed CONCURRENCY at a time until the time budget is spent, then
 * queued alert emails are delivered. Runs may overlap or repeat: claims, results and emails are all idempotent
 * (monitor.ts). Checks happen here only, never in the scan's redirect.
 */
export const BATCH = 20;
export const CONCURRENCY = 5;
export const BUDGET_MS = 45_000;

const strip = (u: string) => u.replace(/^https?:\/\//, "").replace(/\/$/, "");

/** HeyQR's counted scan links (the short-link base and anything under it): a check never requests them. */
export function countedScanMatcher(base: string) {
  const b = new URL(base);
  const prefix = b.pathname.replace(/\/$/, "");
  return (u: URL) => u.origin === b.origin && (u.pathname === prefix || u.pathname.startsWith(`${prefix}/`));
}

async function pool<T>(items: T[], size: number, work: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const item = items[next++];
        if (item !== undefined) await work(item);
      }
    }),
  );
}

export type RunSummary = {
  synced: number;
  checked: number;
  stale: number;
  skipped: number;
  emails: { sent: number; retry: number; cancelled: number };
};

export async function runLinkMonitor(options: { budgetMs?: number; batch?: number } = {}): Promise<RunSummary> {
  const started = Date.now();
  const budget = options.budgetMs ?? BUDGET_MS;
  const token = randomUUID();
  const summary: RunSummary = { synced: 0, checked: 0, stale: 0, skipped: 0, emails: { sent: 0, retry: 0, cancelled: 0 } };
  const isCountedScanUrl = countedScanMatcher(env.NEXT_PUBLIC_SHORT_LINK_BASE);
  const allowLoopback = env.LINK_MONITOR_ALLOW_LOOPBACK === "1";

  summary.synced = await syncMonitors(db);
  while (Date.now() - started < budget) {
    const claims = await claimDue(db, options.batch ?? BATCH, token);
    if (!claims.length) break;
    await pool(claims, CONCURRENCY, async (claim) => {
      if (await ineligibility(db, claim.qrCodeId)) {
        await releaseIneligible(db, claim);
        summary.skipped++;
        return;
      }
      const result = await probeUrl(claim.destination, { allowLoopback, isCountedScanUrl });
      const applied = await applyCheck(db, claim, result);
      if (applied.applied) summary.checked++;
      else summary.stale++;
    });
  }
  await deliverEmails(summary, Math.max(5_000, budget - (Date.now() - started)));
  return summary;
}

async function deliverEmails(summary: RunSummary, budgetMs: number) {
  const started = Date.now();
  while (Date.now() - started < budgetMs) {
    const jobs = await claimEmails(db, 10);
    if (!jobs.length) return;
    for (const job of jobs) {
      try {
        const ctx = await emailContext(db, job);
        if (!ctx) {
          await finishEmail(db, job, { kind: "cancelled" });
          summary.emails.cancelled++;
          continue;
        }
        const message = await alertMessage(job, ctx);
        const sent = await sendLinkAlert({ to: ctx.owner.email, ...message, idempotencyKey: job.idempotencyKey, kind: job.kind });
        if (sent.status === "sent") {
          await finishEmail(db, job, { kind: "sent", providerId: sent.id });
          summary.emails.sent++;
        } else {
          await finishEmail(db, job, { kind: "retry", error: sent.status === "failed" ? sent.reason : "not_configured" });
          summary.emails.retry++;
        }
      } catch (e) {
        // An unknown outcome: retried later with the same idempotency key, so the owner gets it once at most.
        await finishEmail(db, job, { kind: "retry", error: e instanceof Error ? e.name : "unknown" });
        summary.emails.retry++;
      }
    }
  }
}

type Ctx = NonNullable<Awaited<ReturnType<typeof emailContext>>>;

/** The translated alert for the owner's language (English when it isn't known). */
export async function alertMessage(job: Pick<EmailJob, "kind">, ctx: Ctx) {
  const locale: Locale = (routing.locales as readonly string[]).includes(ctx.owner.locale ?? "")
    ? (ctx.owner.locale as Locale)
    : routing.defaultLocale;
  const t = await getTranslations({ locale, namespace: "linkAlert" });
  const when = (d: Date) =>
    `${new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(d)} UTC`;
  const name = ctx.qr.name || t("unnamed");
  const short = ctx.qr.shortCode ? strip(shortLinkUrl(env.NEXT_PUBLIC_SHORT_LINK_BASE, ctx.qr.shortCode)) : "";
  const dest = strip(ctx.incident.destination);
  const prefix = locale === routing.defaultLocale ? "" : `/${locale}`;
  const page = `${env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}${prefix}/dashboard/qr/${ctx.qr.id}`;
  const reasonKey = (r: string) =>
    /^http_\d+$/.test(r)
      ? r === "http_404" || r === "http_410"
        ? "notFound"
        : "serverError"
      : ((["timeout", "dns", "refused", "tls", "too_many_redirects", "reset"] as const).find((k) => k === r) ?? "other");
  const what = t(`reason.${reasonKey(ctx.incident.reason)}`, { dest, status: ctx.incident.httpStatus ?? "" });
  const common = {
    lang: locale,
    dir: textDirection(locale),
    code: [name, short].filter(Boolean).join(" · "),
    footer: t("footer", { name }),
  };
  // HEY-217: Henny, from the app's own public files (an absolute URL, as email clients need), below the essentials.
  const henny = (line: string) => ({
    src: `${env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/email/henny-head-240.png`,
    alt: t("henny.alt"),
    line,
  });
  if (job.kind === "down") {
    const subject = t("down.subject", { name });
    return {
      subject,
      react: LinkAlertEmail({
        ...common,
        preview: t("down.preview"),
        chip: t("down.chip"),
        tone: "bad",
        headline: t("down.headline"),
        facts: [
          { label: t("facts.what"), value: what },
          { label: t("facts.since"), value: t("down.since", { time: when(ctx.incident.failingSince), count: Math.max(ctx.failed, 2) }) },
          { label: t("facts.printed"), value: t("down.printed") },
        ],
        body: t("down.body"),
        cta: t("down.cta"),
        url: `${page}?edit=destination#destination`,
        secondary: t("down.secondary"),
        henny: henny(t("down.henny")),
      }),
    };
  }
  const closed = ctx.incident.closedAt ?? new Date();
  const mins = Math.max(1, Math.round((closed.getTime() - ctx.incident.failingSince.getTime()) / 60_000));
  const duration =
    mins < 120
      ? new Intl.NumberFormat(locale, { style: "unit", unit: "minute", unitDisplay: "long" }).format(mins)
      : new Intl.NumberFormat(locale, { style: "unit", unit: "hour", unitDisplay: "long", maximumFractionDigits: 1 }).format(mins / 60);
  return {
    subject: t("recovered.subject", { name }),
    react: LinkAlertEmail({
      ...common,
      preview: t("recovered.preview", { duration }),
      chip: t("recovered.chip"),
      tone: "ok",
      headline: t("recovered.headline"),
      facts: [
        { label: t("facts.what"), value: t("recovered.what", { dest, time: when(closed) }) },
        { label: t("facts.downFor"), value: t("recovered.downFor", { duration, from: when(ctx.incident.failingSince), to: when(closed) }) },
        { label: t("facts.printed"), value: t("recovered.printed") },
      ],
      body: t("recovered.body"),
      cta: t("recovered.cta"),
      url: `${page}#monitor`,
      secondary: t("recovered.secondary"),
      henny: henny(t("recovered.henny")),
    }),
  };
}
