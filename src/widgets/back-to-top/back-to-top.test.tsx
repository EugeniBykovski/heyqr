// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../messages/en.json";
import { BackToTop } from "./back-to-top";

let reduce = false;
const scrollTo = vi.fn();

beforeEach(() => {
  reduce = false;
  scrollTo.mockReset();
  vi.stubGlobal("scrollTo", scrollTo);
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce") && reduce, media: q }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    queueMicrotask(() => cb(0));
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
  document.body.innerHTML = '<main id="main"></main>';
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const mount = () =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <BackToTop />
    </NextIntlClientProvider>,
  );
const button = () => screen.getByRole("button", { name: /Up/, hidden: true });
const shown = () => button().classList.contains("visible") && !button().classList.contains("invisible");
const scrollPage = (y: number) =>
  act(async () => {
    Object.defineProperty(window, "scrollY", { value: y, configurable: true });
    window.dispatchEvent(new Event("scroll"));
  });

describe("BackToTop", () => {
  it("is hidden near the top and shows once the page is scrolled down", async () => {
    mount();
    expect(shown()).toBe(false);
    await scrollPage(1200);
    expect(shown()).toBe(true);
    await scrollPage(100);
    expect(shown()).toBe(false);
  });

  it("scrolls smoothly to the top and moves focus to the main content, without touching the URL", async () => {
    mount();
    await scrollPage(1200);
    const before = window.location.href;
    fireEvent.click(button());
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
    expect(document.activeElement?.id).toBe("main");
    expect(window.location.href).toBe(before);
  });

  it("jumps instantly for visitors who prefer reduced motion", async () => {
    reduce = true;
    mount();
    await scrollPage(1200);
    fireEvent.click(button());
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "instant" });
  });

  it("is labelled Up with a fuller name for screen readers", () => {
    mount();
    expect(button().textContent).toBe("UpBack to the top of the page");
  });
});
