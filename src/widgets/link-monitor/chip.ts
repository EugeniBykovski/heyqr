import type { getFormatter, getTranslations } from "next-intl/server";
import { chipKey, type MonitorDisplay } from "./display";

type T = Awaited<ReturnType<typeof getTranslations<"monitor">>>;
type F = Awaited<ReturnType<typeof getFormatter>>;

/**
 * HEY-209 design 1 "My QR codes": the compact link status of one code (chip + one line), e.g. "Link OK · Checked
 * 4 min ago", "Not responding · Checking again in 5 min", "Link down · Since 08:50 · we emailed you".
 */
export function monitorChip(d: MonitorDisplay, t: T, format: F, everyMinutes: number, now: Date = new Date()) {
  const v = d.view;
  const ago = (iso: string) => format.relativeTime(new Date(iso), now);
  const time = (iso: string) => format.dateTime(new Date(iso), { timeStyle: "short" });
  const inc = v?.incident ?? null;
  let sub: string;
  if (d.state === "pending") sub = t("sub.pending", { minutes: everyMinutes });
  else if (d.state === "failing" && v)
    sub = t("sub.failing", { minutes: Math.max(1, Math.round((new Date(v.nextCheckAt).getTime() - now.getTime()) / 60_000)) });
  else if (d.state === "down" && inc)
    sub = inc.emailed ? t("sub.downEmailed", { time: time(inc.failingSince) }) : t("sub.down", { time: time(inc.failingSince) });
  else if (d.state === "recovered" && inc?.closedAt) {
    const mins = Math.max(1, Math.round((new Date(inc.closedAt).getTime() - new Date(inc.failingSince).getTime()) / 60_000));
    sub = t("sub.recovered", {
      time: time(inc.closedAt),
      duration: format.number(mins, { style: "unit", unit: "minute", unitDisplay: "short" }),
    });
  } else if (d.state === "fixed" && v?.lastCheckedAt) sub = t("sub.fixed", { ago: ago(v.lastCheckedAt) });
  else if (d.state === "ok" && v?.lastCheckedAt) sub = t("sub.ok", { ago: ago(v.lastCheckedAt) });
  else if (d.state.startsWith("off_")) sub = t(`sub.${d.state as "off_paused" | "off_plan" | "off_inactive"}`);
  else sub = t("sub.pending", { minutes: everyMinutes });
  if (d.inconclusive && (d.state === "ok" || d.state === "pending")) sub = t("sub.inconclusive");
  return { tone: d.tone, label: t(`chip.${chipKey(d.state)}`), sub };
}
