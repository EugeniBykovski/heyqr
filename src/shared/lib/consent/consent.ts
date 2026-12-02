import { useSyncExternalStore } from "react";

/**
 * Cookie consent: the visitor's choice for the one optional category, marketing (the Meta Pixel). Necessary cookies
 * (sign-in, language) need no choice. Stored first-party as `hq_consent=m1|m0` for 180 days, readable by the server so
 * it can tell before rendering; no choice yet means no marketing.
 */
export type MarketingConsent = "granted" | "denied";
export const CONSENT_COOKIE = "hq_consent";
const MAX_AGE_S = 180 * 24 * 60 * 60;
const SETTINGS_EVENT = "hq:consent-settings";

export function parseConsent(raw: string | null | undefined): MarketingConsent | null {
  return raw === "m1" ? "granted" : raw === "m0" ? "denied" : null;
}

const listeners = new Set<() => void>();

function readConsent(): MarketingConsent | null {
  const hit = document.cookie.split("; ").find((c) => c.startsWith(`${CONSENT_COOKIE}=`));
  return parseConsent(hit?.slice(CONSENT_COOKIE.length + 1));
}

export function setMarketingConsent(value: MarketingConsent) {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${CONSENT_COOKIE}=${value === "granted" ? "m1" : "m0"}; Path=/; Max-Age=${MAX_AGE_S}; SameSite=Lax${secure}`;
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The stored choice; `undefined` while server rendering and hydrating (the cookie isn't read until then). */
export function useMarketingConsent(): MarketingConsent | null | undefined {
  return useSyncExternalStore(subscribe, readConsent, () => undefined);
}

/** Opens the consent banner again (footer "Cookie settings"), to change or withdraw the choice. */
export function openConsentSettings() {
  window.dispatchEvent(new Event(SETTINGS_EVENT));
}

export function onConsentSettings(listener: () => void) {
  window.addEventListener(SETTINGS_EVENT, listener);
  return () => window.removeEventListener(SETTINGS_EVENT, listener);
}
