import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/server/auth";
import { create } from "@/server/placements/service";
import { MAX_PLACEMENTS } from "@/server/placements/placements";

const body = z.object({
  names: z.array(z.string().max(200)).min(1).max(MAX_PLACEMENTS),
  idempotencyKey: z.string().min(8).max(64),
});

const STATUS: Record<string, number> = { not_found: 404, invalid: 422, limit: 409, no_plan: 402, key_reused: 409, too_many: 422 };

/**
 * HEY-210 POST /api/placements/<qrId>: creates the owner's placements of one of their Dynamic codes, all or nothing.
 * The same idempotency key again returns the same group (200, created: false). Refusals carry what the page needs to
 * show: row problems (422), current slots (409 limit), or why the code can't have placements.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/placements/[qrId]">) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  const { qrId } = await ctx.params;
  const result = await create(session.user.id, qrId, parsed.data.names, parsed.data.idempotencyKey);
  if (result.ok) return NextResponse.json(result, { status: result.created ? 201 : 200, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json(result, { status: STATUS[result.error] ?? 422, headers: { "Cache-Control": "no-store" } });
}
