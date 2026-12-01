import type http from "node:http";

/* HEY-211: whether a menu site lets the kit's preview show it inside a frame (plain module, unit-tested). */

const header = (h: http.IncomingHttpHeaders, name: string) => {
  const v = h[name];
  return Array.isArray(v) ? v.join(",") : (v ?? "");
};

/** Whether a page with these headers can be framed by this app's pages. */
export function frameAllowed(headers: http.IncomingHttpHeaders, finalUrl: URL, appOrigin: string): boolean {
  const xfo = header(headers, "x-frame-options").toLowerCase();
  if (xfo.includes("deny") || xfo.includes("sameorigin")) return false;
  const csp = header(headers, "content-security-policy");
  const ancestors = csp
    .split(/[;,]/)
    .map((d) => d.trim())
    .find((d) => d.toLowerCase().startsWith("frame-ancestors"));
  if (ancestors) {
    const sources = ancestors.split(/\s+/).slice(1);
    const app = new URL(appOrigin);
    const ok = sources.some((src) => {
      const s = src.replace(/^'|'$/g, "").toLowerCase();
      if (s === "*") return true;
      if (s === "none" || s === "self") return false;
      try {
        const u = new URL(s.includes("://") ? s : `${app.protocol}//${s}`);
        return u.host === app.host || (u.hostname.startsWith("*.") && app.hostname.endsWith(u.hostname.slice(1)));
      } catch {
        return false;
      }
    });
    if (!ok) return false;
  }
  // An https page can't show a plain-http frame (mixed content).
  return !(appOrigin.startsWith("https:") && finalUrl.protocol === "http:");
}
