import { layoutGeometry, type Layout } from "@heyqr/qr-core";

const round = (n: number) => Math.round(n * 10) / 10;

/** A label's finished size as people read it: "50 × 30 mm", or "600 × 600 px" for a screen layout. */
export function labelSize(layout: Layout): string {
  const g = layoutGeometry(layout);
  return `${round(g.width)} × ${round(g.height)} ${layout.unit === "mm" ? "mm" : "px"}`;
}

/** The layout with its caption filled for a sample row (template cards and previews). */
export const withCaption = (layout: Layout, text: string): Layout => ({ ...layout, caption: { ...layout.caption, text } });
