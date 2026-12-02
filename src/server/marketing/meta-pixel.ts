import "server-only";
import { env } from "@/env";
import { appEnv } from "@/server/config";

/** HeyQR's Meta Pixel (Events Manager dataset). Public: it is sent to every visitor's browser that loads the pixel. */
export const DEFAULT_META_PIXEL_ID = "1003892145672270";

/**
 * The pixel ID to load, or null when the pixel is off. `auto` (the default) turns it on in production only, so local
 * and Preview builds (APP_ENV dev) never load it; `on` / `off` force it either way.
 */
export function metaPixelId(): string | null {
  const mode = env.META_PIXEL ?? "auto";
  if (mode === "off" || (mode === "auto" && appEnv !== "production")) return null;
  return env.META_PIXEL_ID ?? DEFAULT_META_PIXEL_ID;
}
