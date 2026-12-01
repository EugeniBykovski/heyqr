import "server-only";
import { timingSafeEqual } from "node:crypto";
import { env } from "@/env";
import { appEnv } from "@/server/config";

/**
 * Scheduled routes (vercel.json crons) authenticate with "Authorization: Bearer <CRON_SECRET>". Without a secret only a
 * local development server runs a job on request; production requires CRON_SECRET.
 */
export function cronAuthorized(header: string | null): boolean {
  const secret = env.CRON_SECRET;
  if (!secret) return appEnv === "dev" && !process.env.VERCEL;
  const want = Buffer.from(`Bearer ${secret}`);
  const got = Buffer.from(header ?? "");
  return got.length === want.length && timingSafeEqual(got, want);
}
