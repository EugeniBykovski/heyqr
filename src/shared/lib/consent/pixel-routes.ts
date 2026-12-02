/**
 * Pages the Meta Pixel may count: public marketing pages only, by their locale-free path. Everything else is left out,
 * because its URL or page can reveal private data: QR details, editors and Print Preview (QR ids and content), Café Kit
 * steps (kit ids, menus), hosted guest pages and short links (customers' menus and content), sign-in, checkout and
 * account pages (tokens, account details), Batch Studio and the API. A query string is allowed only when every
 * parameter is campaign tagging (utm_*, fbclid, gclid), so no checkout state, token or search reaches Meta.
 */
const EXACT = new Set(["/", "/pricing", "/cafe-kit", "/privacy", "/terms", "/developers"]);
const PREFIXES = ["/developers/"];
const CAMPAIGN = /^(utm_[a-z_]+|fbclid|gclid)$/;

export function isPixelRoute(pathname: string, search = ""): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (!EXACT.has(path) && !PREFIXES.some((p) => path.startsWith(p))) return false;
  const keys = [...new URLSearchParams(search).keys()];
  return keys.every((k) => CAMPAIGN.test(k));
}
