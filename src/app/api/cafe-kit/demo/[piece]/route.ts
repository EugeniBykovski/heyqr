import { NextResponse, type NextRequest } from "next/server";
import { KIT_PIECES, type KitPiece } from "@/entities/cafe-kit";
import { routing } from "@/i18n/routing";
import { renderExport } from "@/server/qr/export";
import { DEMO_WIDTHS, demoKit } from "@/widgets/cafe-kit";

/**
 * HEY-212: the Little Fern Café example's pieces as images for the homepage section. The same kit definition and
 * renderer as the real files (one source of truth, captions in the page's language), as PNG at a few fixed widths so
 * the page gets a responsive srcset instead of inlining three large SVGs in its HTML. Public demo content only.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/cafe-kit/demo/[piece]">) {
  const { piece } = await ctx.params;
  const q = request.nextUrl.searchParams;
  const locale = routing.locales.find((l) => l === q.get("locale")) ?? routing.defaultLocale;
  const width = Number(q.get("w"));
  if (!KIT_PIECES.includes(piece as KitPiece) || !DEMO_WIDTHS.includes(width as (typeof DEMO_WIDTHS)[number]))
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  const demo = await demoKit(locale);
  const p = demo.pieces.find((x) => x.piece === piece);
  if (!p) return NextResponse.json({ error: "not_found" }, { status: 404 });
  // The finished width (a frame is wider than its code) at the asked pixel width.
  const file = await renderExport(p.layout, demo.value, "png", { dpi: Math.ceil((width / p.width) * 25.4) });
  return new NextResponse(new Uint8Array(file.body), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
    },
  });
}
