import { getFormatter, getNow, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { cn } from "@/shared/lib/utils";
import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import { Card, CardTitle } from "@/shared/ui/card";
import { chipKey, reasonKey, resultKey, type MonitorDisplay } from "./display";

const strip = (u: string) => u.replace(/^https?:\/\//, "").replace(/\/$/, "");
export const TONE_VARIANT = { ok: "success", warn: "warning", bad: "danger", neutral: "neutral" } as const;

/*
 * HEY-209 design 2–7 "QR details · link monitoring": status, what it means, the change-destination action while the
 * link is down, recent checks of the current destination, last check and cadence. The destination editor itself is
 * the existing one above (features/qr-destination), opened by the action. Server-rendered: no client JavaScript.
 */
export async function MonitorCard({
  display,
  destination,
  email,
  editHref,
  threshold,
  everyMinutes,
}: {
  display: MonitorDisplay;
  destination: string;
  email: string;
  editHref: string;
  threshold: number;
  everyMinutes: number;
}) {
  const t = await getTranslations("monitor");
  const format = await getFormatter();
  const now = await getNow();
  const v = display.view;
  const time = (iso: string) => format.dateTime(new Date(iso), { timeStyle: "short" });
  const dateTime = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" });
  const inc = v?.incident ?? null;
  const dest = strip(destination);
  const result = (c: { outcome: string; httpStatus: number | null; reason: string }) => {
    const r = resultKey(c);
    return r.key === "http" ? t("result.http", { status: r.status }) : t(`result.${r.key}`);
  };
  const minutesTo = (iso: string) => Math.max(1, Math.round((new Date(iso).getTime() - now.getTime()) / 60_000));
  const duration = (a: string, b: string) => {
    const mins = Math.max(1, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60_000));
    return mins < 120
      ? format.number(mins, { style: "unit", unit: "minute", unitDisplay: "short" })
      : format.number(mins / 60, { style: "unit", unit: "hour", unitDisplay: "short", maximumFractionDigits: 1 });
  };
  const lastOk = v?.checks.find((c) => c.outcome === "ok");

  const s = display.state;
  const title = t(`title.${s}`);
  const text =
    s === "ok" && v?.lastCheckedAt && lastOk
      ? t("text.ok", {
          every: everyMinutes,
          time: time(v.lastCheckedAt),
          result: result(lastOk),
          seconds: format.number(lastOk.durationMs / 1000, { maximumFractionDigits: 1 }),
        })
      : s === "failing" && v?.checks[0]
        ? t("text.failing", {
            time: time(v.checks[0].at),
            what: t(`reason.${reasonKey(v.checks[0].reason)}`, { dest, status: v.checks[0].httpStatus ?? "" }),
          })
        : s === "down" && inc
          ? t("text.down", {
              what: t(`reason.${reasonKey(inc.reason)}`, { dest, status: inc.httpStatus ?? "" }),
              count: Math.max(v?.failures ?? 0, threshold),
              time: dateTime(inc.failingSince),
            })
          : s === "recovered" && inc?.closedAt
            ? t("text.recovered", {
                from: time(inc.failingSince),
                to: time(inc.closedAt),
                duration: duration(inc.failingSince, inc.closedAt),
              })
            : s === "fixed" && lastOk
              ? t("text.fixed", { result: result(lastOk) })
              : t(`text.${s}`, { every: everyMinutes });

  return (
    <Card
      id="monitor"
      aria-labelledby="monitor-title"
      className={cn("gap-4", display.tone === "bad" && "border-danger/40", display.tone === "warn" && "border-warning/40")}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle id="monitor-title">{t("cardTitle")}</CardTitle>
        <Badge variant={TONE_VARIANT[display.tone]}>{t(`chip.${chipKey(s)}`)}</Badge>
      </div>
      <div className="flex flex-col gap-1">
        <b className="text-[0.9375rem]">{title}</b>
        <p className="text-caption text-secondary-foreground">{text}</p>
        {display.inconclusive && !s.startsWith("off_") ? <p className="text-caption text-muted-foreground">{t("inconclusive")}</p> : null}
      </div>
      {s === "down" ? (
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="primary" size="sm">
            <Link href={editHref}>{t("changeDestination")}</Link>
          </Button>
        </div>
      ) : s === "failing" && v ? (
        <p className="text-caption text-muted-foreground">{t("failingNote", { threshold, minutes: minutesTo(v.nextCheckAt) })}</p>
      ) : s === "off_plan" ? (
        <Button asChild size="sm" className="self-start">
          <Link href="/pricing#compare">{t("seePlans")}</Link>
        </Button>
      ) : null}
      {v && v.checks.length && !s.startsWith("off_") ? (
        <div className="flex flex-col gap-1.5">
          <h4 id="monitor-checks" className="text-caption font-semibold text-muted-foreground">
            {t("recent")}
          </h4>
          <ul aria-labelledby="monitor-checks" className="flex flex-col divide-y divide-border rounded-lg border border-border">
            {v.checks.slice(0, 5).map((c) => (
              <li key={c.at} className="flex items-center gap-2.5 px-3 py-2 text-[0.8125rem]">
                <span
                  aria-hidden
                  className={cn(
                    "size-2 shrink-0 rounded-full",
                    c.outcome === "ok" ? "bg-success" : c.outcome === "fail" ? "bg-danger" : "bg-border-hover",
                  )}
                />
                <span className="tabular-nums">{time(c.at)}</span>
                <span className="min-w-0 grow">
                  {result(c)}
                  <span className="sr-only">
                    {" · "}
                    {t(`outcome.${c.outcome}`)}
                  </span>
                </span>
                <span className="text-muted-foreground tabular-nums">
                  {c.durationMs < 1000
                    ? format.number(c.durationMs, { style: "unit", unit: "millisecond", unitDisplay: "narrow" })
                    : format.number(c.durationMs / 1000, {
                        style: "unit",
                        unit: "second",
                        unitDisplay: "narrow",
                        maximumFractionDigits: 1,
                      })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {!s.startsWith("off_") ? (
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted-foreground">
          <span>{v?.lastCheckedAt ? t("lastCheck", { time: dateTime(v.lastCheckedAt) }) : t("notChecked")}</span>
          <span>{t("every", { minutes: everyMinutes })}</span>
          <span className="[overflow-wrap:anywhere]">{t("alertsTo", { email })}</span>
        </p>
      ) : null}
    </Card>
  );
}
