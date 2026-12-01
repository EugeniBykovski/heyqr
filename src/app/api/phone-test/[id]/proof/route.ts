import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/server/auth";
import { testProof } from "@/server/phone-test/service";

const body = z.object({ key: z.string().min(1).max(64), token: z.string().min(1).max(64) });

/**
 * HEY-208 POST /api/phone-test/<id>/proof: the attempt's test proof as a PDF at actual size (the preview's page with
 * the test code). The test token travels in the body, never in a URL. Not stored and not a Print Pack file.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/phone-test/[id]/proof">) {
  const { id } = await ctx.params;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  const session = await getSession();
  const proof = await testProof(session?.user.id ?? null, id, parsed.data.key, parsed.data.token);
  if (!proof.ok)
    return NextResponse.json(
      { error: proof.error },
      { status: proof.error === "not_found" ? 404 : proof.error === "changed" ? 409 : 410, headers: { "Cache-Control": "no-store" } },
    );
  return new NextResponse(new Uint8Array(proof.body), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="heyqr-phone-test-proof.pdf"',
      "Cache-Control": "no-store",
    },
  });
}
