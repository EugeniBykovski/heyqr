/**
 * Marks something that sits at the bottom of the screen (a cookie banner, a sticky action bar, the footer). The
 * floating Up button rises above any marked element under it, so it never covers its actions or links.
 */
export const BOTTOM_DOCK = { "data-bottom-dock": "" } as const;
export const BOTTOM_DOCK_SELECTOR = "[data-bottom-dock]";
