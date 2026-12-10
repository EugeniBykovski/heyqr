import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";
import { APP_ENVS, resolveAppEnv } from "@/shared/config/app-env";
import { environmentProblems } from "@/shared/config/env-rules";

/*
 * Typed, validated environment (see docs/ENVIRONMENTS.md).
 * - server: read on the server only; @t3-oss/env throws if client code touches them, and they never enter the bundle.
 * - client: NEXT_PUBLIC_* only. Next.js inlines them at BUILD time, so each Vercel scope must build with its own values.
 * Per-variable formats are below; rules that depend on APP_ENV (dev | production) live in shared/config/env-rules.ts.
 * Set SKIP_ENV_VALIDATION=1 only for CI builds without secrets.
 */
const isServer = typeof window === "undefined";
// Resolved once, before validation: an APP_ENV / VERCEL_ENV conflict fails here with its own message.
const appEnv = isServer ? resolveAppEnv(process.env) : "dev";
const optionalUrl = z.url().optional().or(z.literal(""));

export const env = createEnv({
  server: {
    // dev | production. Defaults from VERCEL_ENV (production → production, preview/development → dev), else dev.
    APP_ENV: z.enum(APP_ENVS).optional(),
    DATABASE_URL: z.url(),
    // Direct (unpooled) connection for migrations; set by the Vercel + Neon integration. Optional locally.
    DATABASE_URL_UNPOOLED: optionalUrl,
    // Only "test", for automated tests and CI fixtures; app environments come from APP_ENV.
    DATABASE_TARGET: z.literal("test").optional(),
    BETTER_AUTH_SECRET: z.string().min(32),
    BETTER_AUTH_URL: z.url(),
    GOOGLE_CLIENT_ID: z.string().min(1),
    GOOGLE_CLIENT_SECRET: z.string().min(1),
    // Payments, email and storage: required in production, all-or-nothing in dev (see env-rules.ts).
    STRIPE_SECRET_KEY: z.string().startsWith("sk_").optional(),
    STRIPE_WEBHOOK_SECRET: z.string().startsWith("whsec_").optional(),
    STRIPE_PRICE_STATIC: z.string().startsWith("price_").optional(),
    STRIPE_PRICE_DYNAMIC_MONTHLY: z.string().startsWith("price_").optional(),
    // Optional add-on: without it the Print Pack can be previewed but not bought (the UI says so).
    STRIPE_PRICE_PRINT_PACK: z.string().startsWith("price_").optional(),
    // Design 4.8 catalog: Stripe Price IDs per currency and offer, as JSON, e.g.
    // {"PLN":{"single":"price_…","pack3":"price_…","starter":"price_…"}}. USD falls back to the STRIPE_PRICE_* above.
    STRIPE_PRICES: z.string().optional(),
    // Plan Price IDs no longer sold but still billed to existing subscribers, as JSON: {"starter":["price_…"],"studio":["price_…"]}.
    STRIPE_PRICES_RETIRED: z.string().optional(),
    DYNAMIC_ACTIVE_CODE_LIMIT: z.coerce.number().int().positive().default(10),
    RESEND_API_KEY: z.string().startsWith("re_").optional(),
    EMAIL_FROM: z.string().min(3).optional(),
    /**
     * HEY-109: the one support contact shown on Pricing, Export and in the footers (and Privacy / Terms once approved).
     * Required in production; unset in dev, nothing is shown rather than a placeholder.
     */
    SUPPORT_EMAIL: z.preprocess((v) => (v === "" ? undefined : v), z.email().optional()),
    S3_REGION: z.string().min(1).optional(),
    S3_BUCKET: z.string().min(1).optional(),
    S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    S3_ENDPOINT: optionalUrl,
    // HEY-188 (docs/PRINT_CMYK.md): an Uncoated FOGRA29 ICC profile in the private bucket, and its exact SHA-256. Both
    // unset: the profile isn't offered. FOGRA39 and GRACoL 2013 are bundled (assets/icc) and need nothing here.
    PRINT_ICC_FOGRA29_KEY: z.string().min(1).optional(),
    PRINT_ICC_FOGRA29_SHA256: z
      .string()
      .regex(/^[0-9a-fA-F]{64}$/)
      .optional(),
    // HEY-209 destination monitoring: Vercel Cron sends "Authorization: Bearer <CRON_SECRET>" to /api/cron/link-monitor.
    // Required in production (env-rules.ts); unset in dev, the job only runs when called with no secret configured.
    CRON_SECRET: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(32).optional()),
    // Development only (env-rules.ts refuses them elsewhere): write emails to this folder instead of sending them, and
    // let destination checks reach loopback addresses (local test servers).
    EMAIL_SINK_DIR: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(1).optional()),
    LINK_MONITOR_ALLOW_LOOPBACK: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["1"]).optional()),
    // HEY-178: the public API's requests per minute and account (defaults: server/api/v1/rate-limit.ts).
    API_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(100_000).optional(),
    API_RATE_LIMIT_EXPORTS_PER_MINUTE: z.coerce.number().int().min(1).max(100_000).optional(),
    UPSTASH_REDIS_REST_URL: optionalUrl,
    UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
    // HEY-175 monitoring (docs/MONITORING.md): Sentry DSN for server and edge errors. Unset: nothing is sent.
    SENTRY_DSN: optionalUrl,
    // Optional: the release name (defaults to the Vercel commit SHA) and environment (defaults to APP_ENV).
    SENTRY_RELEASE: z.string().optional(),
    SENTRY_ENVIRONMENT: z.string().optional(),
    // Meta Pixel (PageView only, after marketing consent). auto: on in production only (never local or Preview);
    // on / off force it. The ID is public by design (it's in every page that loads the pixel).
    META_PIXEL: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["auto", "on", "off"]).optional()),
    META_PIXEL_ID: z.preprocess(
      (v) => (v === "" ? undefined : v),
      z
        .string()
        .regex(/^\d{6,20}$/)
        .optional(),
    ),
  },
  client: {
    NEXT_PUBLIC_APP_URL: z.url(),
    NEXT_PUBLIC_SHORT_LINK_BASE: z.url(),
    // HEY-175: the browser's Sentry DSN (public by design; usually the same project as SENTRY_DSN). Unset: off.
    NEXT_PUBLIC_SENTRY_DSN: optionalUrl,
    NEXT_PUBLIC_SENTRY_ENVIRONMENT: z.string().optional(),
    NEXT_PUBLIC_SENTRY_RELEASE: z.string().optional(),
  },
  experimental__runtimeEnv: {
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SHORT_LINK_BASE: process.env.NEXT_PUBLIC_SHORT_LINK_BASE,
    NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
    NEXT_PUBLIC_SENTRY_ENVIRONMENT: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT,
    NEXT_PUBLIC_SENTRY_RELEASE: process.env.NEXT_PUBLIC_SENTRY_RELEASE,
  },
  // Environment-dependent rules run on the server, where every variable is visible.
  createFinalSchema: (shape, server) =>
    z.object(shape).superRefine((values, ctx) => {
      if (!server) return;
      for (const p of environmentProblems(appEnv, values)) ctx.addIssue({ code: "custom", path: [p.variable], message: p.message });
    }),
  onValidationError: (issues) => {
    const lines = issues.map((i) => {
      const key = i.path?.map((p) => (typeof p === "object" ? p.key : p)).join(".") ?? "(unknown)";
      return `  - ${String(key)}: ${i.message}`;
    });
    throw new Error(
      `Invalid environment variables for APP_ENV=${appEnv} (values are not shown):\n${lines.join("\n")}\nSee .env.example and docs/ENVIRONMENTS.md.`,
    );
  },
  skipValidation: Boolean(process.env.SKIP_ENV_VALIDATION),
  emptyStringAsUndefined: true,
});
