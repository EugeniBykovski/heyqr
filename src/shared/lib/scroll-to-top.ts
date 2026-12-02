/**
 * Scrolls the document to the top as one animation that looks the same in every browser. Native `behavior: "smooth"`
 * uses each engine's own curve: Chromium eases over ~650 ms, but iOS Safari / WebKit covers a long page in ~150 ms,
 * which reads as a jump. Here every frame sets the position directly (instant), so nothing else animates or competes.
 *
 * - Reduced motion: a single instant jump.
 * - The visitor takes over (touch, wheel, keys, pointer): the animation stops where it is.
 * - Calling it again cancels the running animation first, so there is only ever one scroll.
 * Resolves once the page is at the top, or when the animation was stopped.
 */

/** Quick on short pages, never sluggish on long ones. */
export const scrollDuration = (distance: number) => Math.min(900, Math.max(400, 300 + distance * 0.08));

/** Ease in and out: no sudden start (the "jump") and a soft landing. */
export const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

const TAKE_OVER = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
let running: (() => void) | null = null;

export function scrollToTop(): Promise<void> {
  running?.();
  const from = window.scrollY;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (from <= 0 || reduce) {
    window.scrollTo({ top: 0, behavior: "instant" });
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const duration = scrollDuration(from);
    let start: number | null = null;
    let frame = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      for (const type of TAKE_OVER) window.removeEventListener(type, stop);
      if (running === stop) running = null;
      resolve();
    };
    const step = (now: number) => {
      start ??= now;
      const t = Math.min(1, (now - start) / duration);
      window.scrollTo({ top: Math.round(from * (1 - easeInOutCubic(t))), behavior: "instant" });
      if (t < 1) frame = requestAnimationFrame(step);
      else stop();
    };
    // Listeners attach after the activating event has finished dispatching, so the tap or key press that started
    // the scroll doesn't stop it.
    frame = requestAnimationFrame((now) => {
      for (const type of TAKE_OVER) window.addEventListener(type, stop, { passive: true });
      step(now);
    });
    running = stop;
  });
}
