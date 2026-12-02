// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { easeInOutCubic, scrollDuration, scrollToTop } from "./scroll-to-top";

let reduce = false;
let y = 0;
let frames: FrameRequestCallback[] = [];
let now = 0;
const scrollTo = vi.fn((o: ScrollToOptions) => {
  y = o.top ?? y;
});
/** Runs the queued animation frames 16 ms apart, collecting the scroll position after each. */
const run = (max = 200) => {
  const seen: number[] = [];
  for (let i = 0; i < max && frames.length; i++) {
    const queued = frames;
    frames = [];
    now += 16;
    for (const f of queued) f(now);
    seen.push(y);
  }
  return seen;
};

beforeEach(() => {
  reduce = false;
  frames = [];
  now = 0;
  scrollTo.mockClear();
  vi.stubGlobal("scrollTo", scrollTo);
  Object.defineProperty(window, "scrollY", { get: () => y, configurable: true });
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce") && reduce, media: q }));
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    frames.splice(id - 1, 1);
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("scrollToTop", () => {
  it("is one eased animation from the current position to 0, with no jump at the start", async () => {
    y = 6000;
    const done = scrollToTop();
    const path = [6000, ...run()];
    await done;
    expect(path.at(-1)).toBe(0);
    const steps = path.slice(1).map((p, i) => (path[i] ?? 0) - p);
    expect(steps.every((s) => s >= 0)).toBe(true); // always upwards
    expect(steps.slice(0, 3).every((s) => s < 6000 * 0.02)).toBe(true); // a gentle start
    // No frame jumps: the cubic ease peaks at 3× its average speed (one frame's share of the whole distance).
    expect(Math.max(...steps)).toBeLessThanOrEqual(Math.ceil(3 * 6000 * (16 / scrollDuration(6000))) + 1);
    expect(path.length * 16).toBeGreaterThanOrEqual(scrollDuration(6000));
    // Every frame sets the position directly, so the browser's own smooth scrolling never runs alongside.
    expect(scrollTo.mock.calls.every(([o]) => o.behavior === "instant")).toBe(true);
  });

  it("jumps straight to the top with reduced motion", async () => {
    reduce = true;
    y = 3000;
    await scrollToTop();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "instant" });
  });

  it("stops where it is when the visitor takes over", async () => {
    y = 5000;
    const done = scrollToTop();
    run(10);
    const at = y;
    window.dispatchEvent(new Event("touchstart"));
    await done;
    run();
    expect(y).toBe(at);
    expect(at).toBeGreaterThan(0);
  });

  it("eases in and out within 400–900 ms", () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(1)).toBe(1);
    expect(easeInOutCubic(0.1)).toBeLessThan(0.01);
    expect(scrollDuration(100)).toBe(400);
    expect(scrollDuration(50_000)).toBe(900);
  });
});
