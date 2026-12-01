import type { MonitorView } from "@/server/monitor/monitor";

/*
 * HEY-209 design "Link status on every Dynamic code": the state an owner sees for one code, from its monitor and
 * whether it is monitored right now. Plain module (no translations), shared by My QR codes and QR details.
 */
export type MonitorState = "pending" | "ok" | "failing" | "down" | "recovered" | "fixed" | "off_paused" | "off_plan" | "off_inactive";

export type MonitorDisplay = {
  state: MonitorState;
  tone: "ok" | "warn" | "bad" | "neutral";
  /** The last check couldn't tell anything (the site blocked or rate-limited the checker): never counted. */
  inconclusive: boolean;
  view: MonitorView | null;
};

/** Whether a code is monitored now: the short link's own rules (active, plan-held), as the scheduled checker uses. */
export type Coverage = "monitored" | "paused" | "no_plan" | "inactive" | "not_applicable";

export function coverageOf(
  qr: { model: string; status: string; isTrial: boolean; takenDownAt?: Date | null; destination: string | null; shortCode: string | null },
  hosted: boolean,
  plan: boolean,
): Coverage {
  if (qr.model !== "dynamic" || hosted) return "not_applicable";
  if (qr.status === "paused") return "paused";
  if (qr.status !== "active" || qr.takenDownAt || !qr.shortCode || !qr.destination) return "inactive";
  // Starter and Studio only: a code live on the trial alone isn't monitored.
  if (!plan) return "no_plan";
  return "monitored";
}

export function monitorDisplay(coverage: Coverage, view: MonitorView | null): MonitorDisplay | null {
  if (coverage === "not_applicable") return null;
  if (coverage === "paused") return { state: "off_paused", tone: "neutral", inconclusive: false, view };
  if (coverage === "no_plan") return { state: "off_plan", tone: "neutral", inconclusive: false, view };
  if (coverage === "inactive") return { state: "off_inactive", tone: "neutral", inconclusive: false, view };
  const inconclusive = view?.lastOutcome === "inconclusive";
  if (!view || view.status === "pending") return { state: "pending", tone: "neutral", inconclusive, view };
  if (view.status === "down") return { state: "down", tone: "bad", inconclusive, view };
  if (view.status === "failing") return { state: "failing", tone: "warn", inconclusive, view };
  const closed = view.incident && !view.incident.open ? view.incident : null;
  if (closed?.closeReason === "recovered") return { state: "recovered", tone: "ok", inconclusive, view };
  if (closed?.closeReason === "fixed") return { state: "fixed", tone: "ok", inconclusive, view };
  return { state: "ok", tone: "ok", inconclusive, view };
}

/** The HEY-209 chip label key for a state ("Link OK", "Not responding", "Link down", "Back up", …). */
export const chipKey = (s: MonitorState) =>
  s === "fixed" ? "ok" : s === "off_paused" || s === "off_plan" || s === "off_inactive" ? "off" : s;

/** A check's short result key: the HTTP status when there was one, else what went wrong. */
export function resultKey(c: {
  outcome: string;
  httpStatus: number | null;
  reason: string;
}):
  | { key: "http"; status: number }
  | { key: "timeout" | "dns" | "refused" | "tls" | "too_many_redirects" | "reset" | "blocked" | "rate_limited" | "other" } {
  if (c.reason === "blocked" || c.reason === "rate_limited") return { key: c.reason };
  if (c.httpStatus) return { key: "http", status: c.httpStatus };
  const known = ["timeout", "dns", "refused", "tls", "too_many_redirects", "reset"] as const;
  return { key: known.find((k) => k === c.reason) ?? "other" };
}

/** The sentence key for why an incident is open ("returned 404", "didn't answer within 10 seconds", …). */
export function reasonKey(
  reason: string,
): "notFound" | "serverError" | "timeout" | "dns" | "refused" | "tls" | "too_many_redirects" | "reset" | "other" {
  if (reason === "http_404" || reason === "http_410") return "notFound";
  if (/^http_5\d\d$/.test(reason)) return "serverError";
  const known = ["timeout", "dns", "refused", "tls", "too_many_redirects", "reset"] as const;
  return known.find((k) => k === reason) ?? "other";
}
