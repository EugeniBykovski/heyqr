"use client";

import { ArrowUpIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { BOTTOM_DOCK_SELECTOR } from "@/shared/lib/bottom-dock";
import { scrollToTop } from "@/shared/lib/scroll-to-top";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";

/** Scrolled at least this far (and past most of a screen) before the button shows. */
const SHOW_AFTER_PX = 480;
/** Its distance from the bottom edge when nothing is under it. */
const REST_PX = 16;
/** Space kept between the button and a bar or footer under it. */
const GAP_PX = 12;

type Place = { shown: boolean; lift: number };

/**
 * A floating "Up ↑" in the bottom-right corner (on every page, in both reading directions): it shows once the page
 * is scrolled down and hides near the top, and scrolls back to the top without changing the address (instantly for
 * visitors who prefer reduced motion, see scrollToTop). It keeps clear of the safe areas and of every bottom-docked element.
 */
export function BackToTop() {
  const t = useTranslations("nav");
  const ref = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState<Place>({ shown: false, lift: 0 });

  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const vh = window.innerHeight;
      const zone = ref.current?.getBoundingClientRect();
      // Its resting spot (no lift): the bottom 16 px margin plus its own height.
      const restTop = vh - REST_PX - (zone?.height ?? 48);
      let lift = 0;
      for (const dock of document.querySelectorAll<HTMLElement>(BOTTOM_DOCK_SELECTOR)) {
        const r = dock.getBoundingClientRect();
        // Only what covers that spot counts (a bar that is static mid-page on desktop doesn't).
        if (!r.height || r.top >= vh - REST_PX || r.bottom <= restTop) continue;
        if (zone && (r.right <= zone.left || r.left >= zone.right)) continue;
        lift = Math.max(lift, Math.ceil(vh - r.top));
      }
      // Hidden near the top, and when whatever sits under it takes most of the screen (nowhere clear to float).
      const shown = window.scrollY > Math.max(SHOW_AFTER_PX, vh * 0.6) && lift < vh * 0.6;
      setPlace((p) => (p.shown === shown && p.lift === lift ? p : { shown, lift }));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    // A banner or bar that appears, closes or changes size moves the button too.
    const resized = new ResizeObserver(schedule);
    resized.observe(document.body);
    const changed = new MutationObserver(schedule);
    changed.observe(document.body, { childList: true, subtree: true, attributeFilter: ["data-bottom-dock", "hidden"] });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      resized.disconnect();
      changed.disconnect();
    };
  }, []);

  const toTop = async (event: MouseEvent<HTMLButtonElement>) => {
    // detail 0: activated with Enter / Space (or a screen reader), not a tap or a click.
    const fromKeyboard = event.detail === 0;
    const button = event.currentTarget;
    // A tap leaves nothing focused that could pull the page back: the button is about to hide.
    if (!fromKeyboard) button.blur();
    await scrollToTop();
    // Keyboard and screen-reader users continue from the top of the page, not from a button that just hid. Only once
    // the page is at the top, and without scrolling, so focus never starts a second scroll.
    if (fromKeyboard && window.scrollY === 0) {
      const main = document.getElementById("main");
      if (main) {
        if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
        main.focus({ preventScroll: true });
      }
    }
  };

  return (
    <Button
      ref={ref}
      type="button"
      data-back-to-top=""
      variant="primary"
      onClick={(e) => void toTop(e)}
      // Physical right on purpose: the corner stays bottom-right in right-to-left pages too.
      style={{
        right: "max(1rem, calc(env(safe-area-inset-right) + 0.75rem))",
        bottom: place.lift ? `${place.lift + GAP_PX}px` : "max(1rem, calc(env(safe-area-inset-bottom) + 0.75rem))",
      }}
      className={cn(
        "fixed z-30 min-h-12 min-w-12 gap-1.5 rounded-full px-4 shadow-3 transition-[opacity,translate,visibility] duration-(--motion-fast) print:hidden",
        // Hidden is `visibility: hidden`: out of the tab order and the accessibility tree, after the fade.
        place.shown ? "visible translate-y-0 opacity-100" : "invisible translate-y-2 opacity-0",
      )}
    >
      {t("up")}
      <ArrowUpIcon aria-hidden />
      <span className="sr-only">{t("upHint")}</span>
    </Button>
  );
}
