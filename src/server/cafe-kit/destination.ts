import "server-only";
import type http from "node:http";
import { env } from "@/env";
import { countedScanMatcher } from "../monitor/run";
import { probeUrl, type ProbeOutcome } from "../monitor/probe";
import { parseDestination } from "../qr/destination";
import { frameAllowed } from "./frame";

/*
 * HEY-211 "Existing link · Step 1" (design HEY-211 · 3–4): the link the kit will open, checked the way the link monitor
 * checks it (the same SSRF-safe client: public addresses only, no HeyQR scan links, redirects followed, time and size
 * caps), plus whether the site lets itself be shown inside another page. Many sites don't (X-Frame-Options or CSP
 * frame-ancestors); the preview then says so instead of showing an empty frame.
 */

export type MenuLinkCheck =
  | { ok: false; problem: "empty" | "spaces" | "invalid" }
  | {
      ok: true;
      url: string;
      finalUrl: string;
      outcome: ProbeOutcome;
      reason: string;
      status: number | null;
      ms: number;
      embeddable: boolean;
    };

export async function checkMenuLink(raw: string): Promise<MenuLinkCheck> {
  const parsed = parseDestination(raw);
  if (!parsed.ok) return { ok: false, problem: parsed.problem };
  let final: { url: URL; headers: http.IncomingHttpHeaders } | null = null;
  const result = await probeUrl(parsed.url, {
    allowLoopback: env.LINK_MONITOR_ALLOW_LOOPBACK === "1",
    isCountedScanUrl: countedScanMatcher(env.NEXT_PUBLIC_SHORT_LINK_BASE),
    timeoutMs: 8_000,
    onFinal: (f) => {
      final = { url: f.url, headers: f.headers };
    },
  });
  const seen = final as { url: URL; headers: http.IncomingHttpHeaders } | null;
  return {
    ok: true,
    url: parsed.url,
    finalUrl: seen?.url.toString() ?? parsed.url,
    outcome: result.outcome,
    reason: result.reason,
    status: result.httpStatus,
    ms: result.durationMs,
    embeddable: Boolean(seen && result.outcome === "ok" && frameAllowed(seen.headers, seen.url, env.NEXT_PUBLIC_APP_URL)),
  };
}
