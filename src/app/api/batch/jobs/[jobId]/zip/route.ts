import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/server/auth";
import { db } from "@/server/db";
import { jobOf } from "@/server/batch/jobs";
import { batchStore } from "@/server/batch/store";

export const dynamic = "force-dynamic";

/**
 * HEY-213 GET /api/batch/jobs/[jobId]/zip: the owner's batch ZIP (verified files + manifest.csv) as of its last finished
 * round. With private storage, a 302 to a short-lived signed link for that one object; a local development server
 * without storage streams it. A partial ZIP says so in its name.
 */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/batch/jobs/[jobId]/zip">) {
  const { jobId } = await ctx.params;
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const found = await jobOf(db, session.user.id, jobId);
  if (!found) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const { job } = found;
  const store = batchStore();
  if (job.status === "running" || !job.zipKey || !job.zipName || !store) return NextResponse.json({ error: "not_ready" }, { status: 409 });
  const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
  const url = await store.signedUrl(job.zipKey, job.zipName);
  if (url) return NextResponse.redirect(url, { status: 302, headers });
  const body = await store.get(job.zipKey);
  if (!body) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return new NextResponse(Buffer.from(body), {
    headers: { ...headers, "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${job.zipName}"` },
  });
}
