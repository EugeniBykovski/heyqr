import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { phoneAction } from "@/server/phone-test/service";

const body = z.union([
  z.object({ action: z.literal("seen") }),
  z.object({ action: z.literal("answer"), result: z.literal("passed") }),
  z.object({ action: z.literal("answer"), result: z.literal("problem"), problem: z.enum(["hard_scan", "wrong_page"]) }),
]);

/**
 * HEY-208 POST /api/test-scan/<token>: the phone's test page. "seen" when the page's script ran (a link preview or a
 * scanner's prefetch of the page never sends it), then the person's explicit answer. Idempotent: the first answer
 * stays; an expired or superseded test keeps that state. No account; never a scan of the code.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/test-scan/[token]">) {
  const { token } = await ctx.params;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  const d = parsed.data;
  const status = await phoneAction(
    token,
    d.action === "seen"
      ? { action: "seen" }
      : { action: "answer", answer: d.result === "passed" ? { result: "passed" } : { result: "problem", problem: d.problem } },
    request.headers.get("user-agent"),
  );
  if (!status) return NextResponse.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ status }, { headers: { "Cache-Control": "no-store" } });
}
