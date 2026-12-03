"use client";

import Script from "next/script";
import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "@/i18n/navigation";
import { isPixelRoute, META_PIXEL_COOKIES, useMarketingConsent } from "@/shared/lib/consent";

type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[];
  push: Fbq;
  loaded: boolean;
  version: string;
  disablePushState?: boolean;
};
declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

const FBEVENTS = "https://connect.facebook.net/en_US/fbevents.js";
/** The last page view sent (path + query): a re-render, hydration or a consent change never repeats it. */
let lastSent: string | null = null;

/**
 * Meta's base pixel code, set up before fbevents.js loads: the `fbq` queue from the snippet, then
 *   - `disablePushState`: no automatic PageView on client-side navigation (this component sends each one itself);
 *   - `autoConfig` off: no automatic event collection (button clicks, page metadata) and no automatic advanced
 *     matching; `init` gets the ID only, so no customer data is ever matched.
 */
function installFbq(pixelId: string) {
  if (window.fbq) return;
  const fbq = function (...args: unknown[]) {
    // As Meta's snippet: `this` is fbq once fbevents.js has loaded; until then each call waits in the queue.
    if (fbq.callMethod) Reflect.apply(fbq.callMethod, fbq, args);
    else fbq.queue.push(args);
  } as Fbq;
  fbq.push = fbq;
  fbq.loaded = true;
  fbq.version = "2.0";
  fbq.queue = [];
  fbq.disablePushState = true;
  window.fbq = fbq;
  if (!window._fbq) window._fbq = fbq;
  fbq("set", "autoConfig", false, pixelId);
  fbq("init", pixelId);
}

/** Removes Meta's first-party cookies after the visitor withdraws consent. */
function clearMetaCookies() {
  const host = window.location.hostname;
  for (const name of META_PIXEL_COOKIES)
    for (const domain of ["", `; Domain=${host}`, `; Domain=.${host.split(".").slice(-2).join(".")}`])
      document.cookie = `${name}=; Path=/; Max-Age=0${domain}`;
}

/**
 * Meta Pixel, PageView only (registered once in the site layout). Nothing loads and nothing is sent until the visitor
 * allows marketing cookies; then one PageView on the current page if it's eligible (isPixelRoute), and one per later
 * eligible route change. Declining or withdrawing sends `consent revoke`, sends nothing more and clears Meta's cookies.
 */
/** Whether fbq was set up on this page: from then on the script tag stays (an external store, not effect state). */
let installed = false;
const installedListeners = new Set<() => void>();
const markInstalled = () => {
  if (installed) return;
  installed = true;
  for (const l of installedListeners) l();
};
const subscribeInstalled = (l: () => void) => {
  installedListeners.add(l);
  return () => installedListeners.delete(l);
};

export function MetaPixel({ pixelId }: { pixelId: string }) {
  const consent = useMarketingConsent();
  const pathname = usePathname();
  const load = useSyncExternalStore(
    subscribeInstalled,
    () => installed,
    () => false,
  );

  useEffect(() => {
    if (consent === undefined) return;
    if (consent !== "granted") {
      if (window.fbq) {
        window.fbq("consent", "revoke");
        clearMetaCookies();
      }
      return;
    }
    const { search } = window.location;
    if (!isPixelRoute(pathname, search)) return;
    const key = `${window.location.pathname}${search}`;
    if (lastSent === key) return;
    installFbq(pixelId);
    markInstalled();
    window.fbq?.("consent", "grant");
    window.fbq?.("track", "PageView");
    lastSent = key;
  }, [consent, pathname, pixelId]);

  return load ? <Script id="meta-pixel" src={FBEVENTS} strategy="afterInteractive" /> : null;
}
