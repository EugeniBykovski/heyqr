// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../messages/en.json";
import { BackToTop } from "./back-to-top";

const scrollToTop = vi.fn(async () => {
  Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
});
vi.mock("@/shared/lib/scroll-to-top", () => ({ scrollToTop: () => scrollToTop() }));

let reduce = false;
const scrollTo = vi.fn();

beforeEach(() => {
  reduce = false;
  scrollTo.mockReset();
  scrollToTop.mockClear();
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

  it("a tap scrolls to the top once, leaves focus alone and keeps the URL", async () => {
    mount();
    await scrollPage(1200);
    const before = window.location.href;
    button().focus();
    await act(async () => {
      fireEvent.click(button(), { detail: 1 });
    });
    expect(scrollToTop).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(document.body);
    expect(window.location.href).toBe(before);
  });

  it("from the keyboard, focus moves to the main content once the page is at the top, without scrolling", async () => {
    const main = document.getElementById("main");
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    mount();
    await scrollPage(1200);
    await act(async () => {
      fireEvent.click(button(), { detail: 0 });
    });
    expect(scrollToTop).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(main);
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    focus.mockRestore();
  });

  it("is labelled Up with a fuller name for screen readers", () => {
    mount();
    expect(button().textContent).toBe("UpBack to the top of the page");
  });
});
