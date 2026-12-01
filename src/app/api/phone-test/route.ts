import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/server/auth";
import { startTest } from "@/server/phone-test/service";

const body = z.union([
  z.object({ sample: z.literal(true), settings: z.record(z.string(), z.unknown()).default({}) }),
  z.object({ layoutId: z.string().min(1).max(64), settings: z.record(z.string(), z.unknown()).default({}) }),
]);

const status = (error: string) =>
  error === "unauthorized" ? 401 : error === "not_found" ? 404 : error === "limited" ? 429 : error === "invalid" ? 400 : 422;

/**
 * HEY-208 POST /api/phone-test: starts "Test on your phone" for the preview's layout and print settings (the owner,
 * signed in, as Print Preview) or for the public sample (anyone, as /print/sample). Answers the test link, the test
 * code drawn by the production renderer, the attempt's poll key and what it is bound to. Never a Print Pack file.
 */
export async function POST(request: NextRequest) {
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  const sample = "sample" in parsed.data;
  const session = sample ? null : await getSession();
  const address = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  const result = await startTest(
    session?.user.id ?? null,
    "sample" in parsed.data
      ? { sample: true, settings: parsed.data.settings }
      : { layoutId: parsed.data.layoutId, settings: parsed.data.settings },
    address,
  );
  if (!result.ok)
    return NextResponse.json({ error: result.error }, { status: status(result.error), headers: { "Cache-Control": "no-store" } });
  return NextResponse.json(result.test, { headers: { "Cache-Control": "no-store" } });
}
