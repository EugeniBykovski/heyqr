// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let path = "/";
vi.mock("@/i18n/navigation", () => ({ usePathname: () => path }));
vi.mock("next/script", () => ({ default: (p: { src: string }) => <script data-testid="fbevents" data-src={p.src} /> }));
let MetaPixel: typeof import("./meta-pixel").MetaPixel;
let setMarketingConsent: typeof import("@/shared/lib/consent").setMarketingConsent;

const calls = () => (window.fbq?.queue ?? []).map((a) => Array.from(a as ArrayLike<unknown>).join(" "));
const views = () => calls().filter((c) => c === "track PageView").length;
const go = (p: string) => {
  path = p;
  window.history.pushState({}, "", p);
};

describe("Meta Pixel (PageView after marketing consent)", () => {
  beforeEach(async () => {
    // A fresh page load: the module's record of the last PageView starts empty.
    vi.resetModules();
    ({ MetaPixel } = await import("./meta-pixel"));
    ({ setMarketingConsent } = await import("@/shared/lib/consent"));
    document.cookie = "hq_consent=; Path=/; Max-Age=0";
    delete window.fbq;
    delete window._fbq;
    go("/");
  });
  afterEach(cleanup);

  it("loads and sends nothing without a choice or after declining", () => {
    const r = render(<MetaPixel pixelId="1003892145672270" />);
    expect(window.fbq).toBeUndefined();
    act(() => setMarketingConsent("denied"));
    r.rerender(<MetaPixel pixelId="1003892145672270" />);
    expect(window.fbq).toBeUndefined();
    expect(document.querySelector("[data-testid=fbevents]")).toBeNull();
  });

  it("after consent: one PageView, no automatic config, no duplicates from re-renders or consent updates", () => {
    const r = render(<MetaPixel pixelId="1003892145672270" />);
    act(() => setMarketingConsent("granted"));
    expect(calls().slice(0, 2)).toEqual(["set autoConfig false 1003892145672270", "init 1003892145672270"]);
    expect(window.fbq?.disablePushState).toBe(true);
    expect(views()).toBe(1);
    expect(document.querySelector("[data-testid=fbevents]")?.getAttribute("data-src")).toBe(
      "https://connect.facebook.net/en_US/fbevents.js",
    );
    r.rerender(<MetaPixel pixelId="1003892145672270" />);
    act(() => setMarketingConsent("granted"));
    expect(views()).toBe(1);
  });

  it("one PageView per eligible route change; private routes send nothing", () => {
    act(() => setMarketingConsent("granted"));
    const r = render(<MetaPixel pixelId="1003892145672270" />);
    expect(views()).toBe(1);
    go("/pricing");
    r.rerender(<MetaPixel pixelId="1003892145672270" />);
    expect(views()).toBe(2);
    go("/dashboard/qr/Q8d3");
    r.rerender(<MetaPixel pixelId="1003892145672270" />);
    go("/cafe-kit");
    r.rerender(<MetaPixel pixelId="1003892145672270" />);
    expect(views()).toBe(3);
  });

  it("withdrawing consent revokes it and stops later events", () => {
    act(() => setMarketingConsent("granted"));
    const r = render(<MetaPixel pixelId="1003892145672270" />);
    act(() => setMarketingConsent("denied"));
    expect(calls().at(-1)).toBe("consent revoke");
    go("/pricing");
    r.rerender(<MetaPixel pixelId="1003892145672270" />);
    expect(views()).toBe(1);
  });
});
