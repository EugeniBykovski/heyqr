import Image from "next/image";
import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils";
import iphone from "./iphone-pro.png";

/*
 * The iPhone 18 Pro artwork for every phone mockup (Explore QR types, the Café Kit examples, the editor's "After
 * scanning" previews). The box keeps the artwork's own aspect ratio (1406 × 2822), so it reserves its height before
 * anything loads. The live screen sits exactly in the artwork's transparent opening (measured from the PNG: x 100–1305,
 * y 100–2721, corner radius ≈ 189 px) and is clipped to its rounded corners; the artwork is drawn on top, decorative
 * and transparent to clicks and touch, so the content underneath scrolls, taps and links as before. `inset` keeps the
 * content's top clear of the camera island (its bottom is at y 250, ≈ 12.4 % of the screen's width below the top).
 */
const SCREEN = {
  left: `${(100 / 1406) * 100}%`,
  top: `${(100 / 2822) * 100}%`,
  width: `${(1206 / 1406) * 100}%`,
  height: `${(2622 / 2822) * 100}%`,
  // Elliptical radius: the same 189 px corner as a share of the screen's width and of its height.
  borderRadius: `${(189 / 1206) * 100}% / ${(189 / 2622) * 100}%`,
};

export function PhoneFrame({
  children,
  className,
  screenClassName,
  inset = true,
}: {
  children: ReactNode;
  /** Sizing of the whole phone (its width; the height follows the artwork). */
  className?: string;
  screenClassName?: string;
  /** Pad the screen's top below the camera island (off for content that handles it itself). */
  inset?: boolean;
}) {
  return (
    <div data-slot="phone-frame" className={cn("relative aspect-[1406/2822] w-full", className)}>
      <div
        data-slot="phone-screen"
        style={SCREEN}
        className={cn("absolute isolate flex flex-col overflow-hidden bg-surface", inset && "pt-[14%]", screenClassName)}
      >
        {children}
      </div>
      <Image
        src={iphone}
        width={1406}
        height={2822}
        alt=""
        aria-hidden
        draggable={false}
        sizes="(min-width: 1024px) 22rem, 80vw"
        className="pointer-events-none absolute inset-0 z-10 size-full select-none"
      />
    </div>
  );
}
