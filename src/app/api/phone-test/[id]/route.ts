import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/server/auth";
import { pollTest } from "@/server/phone-test/service";

/**
 * HEY-208 GET /api/phone-test/<id>: the attempt's state for the preview that started it (poll key in the
 * x-phone-test-key header; an owner's attempt also needs the owner signed in). Unknown, another account's or a wrong
 * key: 404, the same answer.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/phone-test/[id]">) {
  const { id } = await ctx.params;
  const key = request.headers.get("x-phone-test-key") ?? "";
  const session = await getSession();
  const test = await pollTest(session?.user.id ?? null, id, key);
  if (!test) return NextResponse.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json(test, { headers: { "Cache-Control": "no-store" } });
}
