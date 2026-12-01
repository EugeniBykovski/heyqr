import { promises as dns } from "node:dns";
import type { LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";

/*
 * HEY-209: one check of a destination, with an SSRF-safe HTTP client. Plain module (no "server-only", no env) so the
 * unit tests run it against local servers. Rules:
 * - only http and https on the standard ports, no credentials in the address;
 * - every address the name resolves to must be public: private, loopback, link-local, carrier-grade NAT, reserved,
 *   documentation, multicast and IPv4-mapped/NAT64 forms of those are refused, and the socket connects to the address
 *   that was checked (no second lookup between the check and the connection);
 * - redirects are followed by hand, each target checked the same way, at most MAX_REDIRECTS;
 * - one time budget for the whole chain and a cap on the bytes read;
 * - HeyQR's own counted scan links (/r/<code>) are never requested, so a check can't count as a scan.
 */

export type ProbeOutcome = "ok" | "fail" | "inconclusive";
export type ProbeResult = { outcome: ProbeOutcome; reason: string; httpStatus: number | null; durationMs: number };

export const PROBE_TIMEOUT_MS = 10_000;
export const MAX_REDIRECTS = 5;
export const MAX_BYTES = 64 * 1024;
export const USER_AGENT = "HeyQR-LinkCheck/1.0 (+https://www.heyqr.me; checks a printed QR code's destination)";

const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  blocked.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["100::", 64],
  ["2001::", 32],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
] as const)
  blocked.addSubnet(net, prefix, "ipv6");

/** The IPv4 address inside an IPv4-mapped (::ffff:a.b.c.d) or NAT64 (64:ff9b::a.b.c.d) IPv6 address. */
function embeddedIpv4(ip: string): string | null {
  const m = ip.toLowerCase().match(/^(?:::ffff:|64:ff9b::)(?:0:)?([0-9a-f.:]+)$/);
  if (!m?.[1]) return null;
  const tail = m[1];
  if (isIP(tail) === 4) return tail;
  const hex = tail.split(":");
  if (hex.length === 2 && hex.every((h) => /^[0-9a-f]{1,4}$/.test(h))) {
    const n = (parseInt(hex[0] ?? "0", 16) << 16) | parseInt(hex[1] ?? "0", 16);
    return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
  }
  return null;
}

/** Whether an address may never be requested by a check (anything that isn't a public unicast address). */
export function isBlockedAddress(ip: string, options: { allowLoopback?: boolean } = {}): boolean {
  const family = isIP(ip);
  if (family === 0) return true;
  if (family === 6) {
    const v4 = embeddedIpv4(ip);
    if (v4) return isBlockedAddress(v4, options);
    if (ip.toLowerCase().startsWith("64:ff9b:")) return true;
  }
  if (options.allowLoopback && (ip === "::1" || (family === 4 && ip.startsWith("127.")))) return false;
  return blocked.check(ip, family === 4 ? "ipv4" : "ipv6");
}

export type ProbeOptions = {
  timeoutMs?: number;
  maxRedirects?: number;
  maxBytes?: number;
  /** Name resolution (tests use their own). Must return every address. */
  lookup?: (host: string) => Promise<LookupAddress[]>;
  /** Development only (local test servers): loopback addresses and any port are allowed. */
  allowLoopback?: boolean;
  /** A URL that must never be requested (HeyQR's counted scan links). */
  isCountedScanUrl?: (url: URL) => boolean;
  /** HEY-211: the final answer's URL and headers (after redirects), for callers that need more than the outcome. */
  onFinal?: (final: { url: URL; status: number; headers: http.IncomingHttpHeaders }) => void;
};

type Refusal = { outcome: ProbeOutcome; reason: string };

/** Checks one URL before it is requested: scheme, credentials, port, a literal address, HeyQR's own scan links. */
export function refuseUrl(url: URL, options: ProbeOptions = {}): Refusal | null {
  if (url.protocol !== "http:" && url.protocol !== "https:") return { outcome: "inconclusive", reason: "unsupported_scheme" };
  if (url.username || url.password) return { outcome: "inconclusive", reason: "credentials" };
  if (
    url.port &&
    !options.allowLoopback &&
    !((url.protocol === "http:" && url.port === "80") || (url.protocol === "https:" && url.port === "443"))
  )
    return { outcome: "inconclusive", reason: "unsupported_port" };
  if (options.isCountedScanUrl?.(url)) return { outcome: "inconclusive", reason: "heyqr_short_link" };
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && isBlockedAddress(host, options)) return { outcome: "inconclusive", reason: "blocked_address" };
  if (!isIP(host) && (/^localhost$/i.test(host) || /\.(localhost|local|internal|home\.arpa)$/i.test(host)) && !options.allowLoopback)
    return { outcome: "inconclusive", reason: "blocked_address" };
  return null;
}

const errCode = (e: unknown) => (e && typeof e === "object" && "code" in e ? String((e as { code: unknown }).code) : "");

/** How a failed request is read: the guest would see an error (fail), or it says nothing about the link (inconclusive). */
export function classifyError(e: unknown): Refusal {
  const code = errCode(e);
  if (code === "ENOTFOUND") return { outcome: "fail", reason: "dns" };
  if (code === "ECONNREFUSED") return { outcome: "fail", reason: "refused" };
  if (code === "ECONNRESET" || code === "EPIPE") return { outcome: "fail", reason: "reset" };
  if (code === "ETIMEDOUT" || code === "ABORT_ERR" || code === "ERR_TIMEOUT") return { outcome: "fail", reason: "timeout" };
  if (/^(CERT_|ERR_TLS|ERR_SSL|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_|HOSTNAME_MISMATCH|ERR_CERT)/.test(code) || code === "EPROTO")
    return { outcome: "fail", reason: "tls" };
  // Our side: a temporary resolver failure, no route out, or anything unknown says nothing about the destination.
  if (code === "EAI_AGAIN" || code === "ESERVFAIL") return { outcome: "inconclusive", reason: "dns_temporary" };
  if (code === "ENETUNREACH" || code === "EHOSTUNREACH" || code === "EADDRNOTAVAIL") return { outcome: "inconclusive", reason: "network" };
  return { outcome: "inconclusive", reason: "checker_error" };
}

/**
 * How a final HTTP status is read. Success is any 2xx. A missing page (404, 410) or a server error (5xx) is what a guest
 * would see too: fail. A checker that is blocked or rate-limited (401, 403, 407, 429, a 503 asking to retry later) and
 * any other 4xx (often a site refusing automated requests) say nothing about the link: inconclusive, never an alert.
 */
export function classifyStatus(status: number, headers: http.IncomingHttpHeaders): Refusal {
  if (status >= 200 && status < 300) return { outcome: "ok", reason: `http_${status}` };
  if (status === 429 || (status === 503 && headers["retry-after"] !== undefined))
    return { outcome: "inconclusive", reason: "rate_limited" };
  if (status === 401 || status === 403 || status === 407 || headers["cf-mitigated"] !== undefined)
    return { outcome: "inconclusive", reason: "blocked" };
  if (status === 404 || status === 410) return { outcome: "fail", reason: `http_${status}` };
  if (status >= 500 && status < 600) return { outcome: "fail", reason: `http_${status}` };
  return { outcome: "inconclusive", reason: `http_${status}` };
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

async function resolvePublic(host: string, options: ProbeOptions): Promise<{ address: string; family: number } | Refusal> {
  const bare = host.replace(/^\[|\]$/g, "");
  if (isIP(bare)) return { address: bare, family: isIP(bare) };
  let addresses: LookupAddress[];
  try {
    addresses = await (options.lookup ?? ((h: string) => dns.lookup(h, { all: true, verbatim: true })))(bare);
  } catch (e) {
    return classifyError(e);
  }
  if (addresses.length === 0) return { outcome: "fail", reason: "dns" };
  // Every answer must be public: a name that also points inside a network is refused as a whole.
  if (addresses.some((a) => isBlockedAddress(a.address, options))) return { outcome: "inconclusive", reason: "blocked_address" };
  const first = addresses[0];
  return first ? { address: first.address, family: first.family } : { outcome: "fail", reason: "dns" };
}

/** One GET to a checked address. Resolves with the status and headers once the head (and a few bytes) have arrived. */
function request(
  url: URL,
  target: { address: string; family: number },
  signal: AbortSignal,
  maxBytes: number,
): Promise<{ status: number; headers: http.IncomingHttpHeaders }> {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === "https:" ? https : http;
    const req = lib.request(
      {
        protocol: url.protocol,
        hostname: url.hostname.replace(/^\[|\]$/g, ""),
        port: url.port || (url.protocol === "https:" ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: "GET",
        signal,
        // The connection goes to the address checked above, never to a second answer of the resolver.
        lookup: (_host, opts, cb) => {
          const o = opts as { all?: boolean };
          if (o.all) (cb as (e: null, a: LookupAddress[]) => void)(null, [{ address: target.address, family: target.family }]);
          else (cb as (e: null, a: string, f: number) => void)(null, target.address, target.family);
        },
        servername: isIP(url.hostname) ? undefined : url.hostname,
        agent: false,
        headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml,*/*;q=0.8", "accept-encoding": "identity" },
      },
      (res) => {
        let read = 0;
        const done = () => {
          res.destroy();
          resolve({ status: res.statusCode ?? 0, headers: res.headers });
        };
        res.on("data", (chunk: Buffer) => {
          read += chunk.length;
          if (read >= maxBytes) done();
        });
        res.on("end", done);
        res.on("error", done);
        // The status is all a check needs: a body that keeps streaming is cut at maxBytes, and redirects aren't read.
        if (REDIRECTS.has(res.statusCode ?? 0)) done();
      },
    );
    req.on("error", reject);
    req.end();
  });
}

/** Checks a destination: its final answer after redirects, within the time budget. Never throws. */
export async function probeUrl(raw: string, options: ProbeOptions = {}): Promise<ProbeResult> {
  const started = Date.now();
  const timeoutMs = options.timeoutMs ?? PROBE_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? MAX_REDIRECTS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const finish = (r: Refusal, httpStatus: number | null = null): ProbeResult => ({ ...r, httpStatus, durationMs: Date.now() - started });
  try {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return finish({ outcome: "inconclusive", reason: "invalid_url" });
    }
    for (let hop = 0; ; hop++) {
      const refused = refuseUrl(url, options);
      if (refused) return finish(refused);
      const target = await resolvePublic(url.hostname, options);
      if ("outcome" in target) return finish(target);
      if (controller.signal.aborted) return finish({ outcome: "fail", reason: "timeout" });
      let res: { status: number; headers: http.IncomingHttpHeaders };
      try {
        res = await request(url, target, controller.signal, options.maxBytes ?? MAX_BYTES);
      } catch (e) {
        return finish(controller.signal.aborted ? { outcome: "fail", reason: "timeout" } : classifyError(e));
      }
      if (REDIRECTS.has(res.status) && res.headers.location) {
        if (hop >= maxRedirects) return finish({ outcome: "fail", reason: "too_many_redirects" }, res.status);
        try {
          url = new URL(res.headers.location, url);
        } catch {
          return finish({ outcome: "fail", reason: "bad_redirect" }, res.status);
        }
        continue;
      }
      options.onFinal?.({ url, status: res.status, headers: res.headers });
      return finish(classifyStatus(res.status, res.headers), res.status);
    }
  } finally {
    clearTimeout(timer);
  }
}
