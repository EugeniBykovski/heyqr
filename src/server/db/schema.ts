import { relations, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type { LayoutRecordDesign } from "../../entities/qr/model/design-schema";
import type { AnyQrContent, HostedContent } from "../../entities/qr/model/hosted";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

/* ───────────── Better Auth (users, sessions, OAuth accounts) ───────────── */

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  locale: text("locale"),
  stripeCustomerId: text("stripe_customer_id").unique(),
  /** Design 9.x Starter trial: set once when the trial starts (no card, no automatic charge). */
  trialStartedAt: timestamp("trial_started_at", { withTimezone: true }),
  trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
  ...timestamps,
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    ...timestamps,
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    ...timestamps,
  },
  (t) => [index("account_user_idx").on(t.userId)],
);

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  ...timestamps,
});

/* ───────────── Product ───────────── */

export const qrModel = pgEnum("qr_model", ["static", "dynamic"]);
export const qrStatus = pgEnum("qr_status", ["draft", "active", "paused", "archived"]);
export const purchaseStatus = pgEnum("purchase_status", ["pending", "paid", "refunded", "failed"]);
export const exportFormat = pgEnum("export_format", ["png", "svg", "pdf"]);

/** A QR code: what it encodes. Design lives in its layouts. */
export const qrCode = pgTable(
  "qr_code",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** The code's content: encoded in the pattern (direct types) or, for hosted pages, the owner's working draft. */
    content: jsonb("content").$type<AnyQrContent>().notNull(),
    model: qrModel("model").notNull().default("static"),
    status: qrStatus("status").notNull().default("draft"),
    /** Dynamic codes only: permanent slug printed in the code. */
    shortCode: text("short_code").unique(),
    /** Dynamic codes only: where the short link redirects; editable after printing. */
    destination: text("destination"),
    /** The destination before the most recent change (HEY-123; full history is HEY-125). */
    previousDestination: text("previous_destination"),
    /** HEY-123: when the destination last changed, set by the server in the same write. Null for older rows. */
    destinationChangedAt: timestamp("destination_changed_at", { withTimezone: true }),
    /**
     * HEY-128: the destination's own revision, advanced by each actual destination change (never by design saves or
     * other edits). Change destination sends the revision it opened with; a save from an older one is a conflict.
     */
    destinationRevision: integer("destination_revision").notNull().default(0),
    /** Set when a static code is bought. Every layout and format is then included. */
    purchasedAt: timestamp("purchased_at", { withTimezone: true }),
    /** Soft delete: hidden everywhere and the short link stops; cleared again by Undo. */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    /** The trial's one test Dynamic code: its short link redirects while the trial runs or a plan is active. */
    isTrial: boolean("is_trial").notNull().default(false),
    /** Design 8.x Print Pack: set when the Print Pack of this code is bought (print PDF, editable SVG, specifications). */
    printPackAt: timestamp("print_pack_at", { withTimezone: true }),
    /**
     * HEY-182 moderation (design 11.0 "Report this page → moderation queue → Unavailable"): set by an operator after a
     * report. The short link and its page answer "unavailable" whatever the code's status, so the owner's Resume or
     * Publish can't bring it back; only the operator's restore clears it. Null for every code that was never taken down.
     */
    takenDownAt: timestamp("taken_down_at", { withTimezone: true }),
    /** The report reason the takedown was for (REPORT_REASONS). */
    takedownReason: text("takedown_reason"),
    /**
     * HEY-77: the random key of the browser draft this code was saved from (kept in that browser until the save
     * succeeds). Saving the same draft again for the same account returns this code instead of a duplicate.
     */
    guestClaimKey: text("guest_claim_key"),
    ...timestamps,
  },
  (t) => [
    index("qr_code_user_idx").on(t.userId, t.updatedAt),
    uniqueIndex("qr_code_guest_claim_uq")
      .on(t.userId, t.guestClaimKey)
      .where(sql`${t.guestClaimKey} is not null and ${t.deletedAt} is null`),
  ],
);

/**
 * Hosted pages (design 10.x / 11.x): an immutable published snapshot of a hosted code's content. The code's `content`
 * is the owner's working draft; the public page only ever shows the latest version here. Publishing again adds a
 * version (the QR, its short link and its scans stay the same); older versions are kept for history and rollback.
 */
export const qrHostedVersion = pgTable(
  "qr_hosted_version",
  {
    id: text("id").primaryKey(),
    qrCodeId: text("qr_code_id")
      .notNull()
      .references(() => qrCode.id, { onDelete: "cascade" }),
    /** 1, 2, 3… per code. */
    version: integer("version").notNull(),
    /** Validated hosted content (versioned JSON, `v`), images and the PDF as `asset:<id>` references. */
    content: jsonb("content").$type<HostedContent>().notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("qr_hosted_version_qr_uq").on(t.qrCodeId, t.version)],
);

/** "Report this page" on a public hosted page. Stored for review; nothing is changed automatically. */
export const pageReport = pgTable(
  "page_report",
  {
    id: text("id").primaryKey(),
    /** The short link the visitor reported (kept even if the code is deleted later). */
    shortCode: text("short_code").notNull(),
    qrCodeId: text("qr_code_id").references(() => qrCode.id, { onDelete: "set null" }),
    /** The published version the visitor saw, when there was one. */
    version: integer("version"),
    reason: text("reason").notNull(),
    details: text("details").notNull().default(""),
    email: text("email"),
    /** sha256 of the reporter's address and a server secret: rate limiting without storing the address. */
    reporterHash: text("reporter_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("page_report_code_idx").on(t.shortCode, t.createdAt), index("page_report_reporter_idx").on(t.reporterHash, t.createdAt)],
);

/** /developers "Email me": who wants to hear when the packages are published. One row per address and topic. */
export const developerNotify = pgTable(
  "developer_notify",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    /** What they asked about: "packages" (npm release) or "rest" (the REST API waitlist). */
    topic: text("topic").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("developer_notify_email_topic_uq").on(t.email, t.topic)],
);

/**
 * Design 12.x "Was this page helpful?": one answer per click, by docs page id. Nothing about the visitor is stored
 * (no account, address, cookie or user agent): the counts per page are the whole point.
 */
export const docFeedback = pgTable(
  "doc_feedback",
  {
    id: text("id").primaryKey(),
    page: text("page").notNull(),
    helpful: boolean("helpful").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("doc_feedback_page_idx").on(t.page, t.createdAt)],
);

/** A named design of a QR code (Business card, Poster…). One QR has many layouts. */
export const qrLayout = pgTable(
  "qr_layout",
  {
    id: text("id").primaryKey(),
    qrCodeId: text("qr_code_id")
      .notNull()
      .references(() => qrCode.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Versioned design record (schemaVersion, layout, editor settings); read it through readLayoutRecord. */
    design: jsonb("design").$type<LayoutRecordDesign>().notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("qr_layout_qr_idx").on(t.qrCodeId, t.sortOrder)],
);

/**
 * HEY-125: one row per actual destination change of a Dynamic code, written by changeDestination in the same transaction
 * (and with the same server time) as the change itself. The first destination, set when the code is created, has no
 * row; neither has a save of the same address. Older changes made before this table existed have no rows: only their
 * last change is known (qr_code.previous_destination / destination_changed_at, HEY-123).
 */
export const destinationChange = pgTable(
  "destination_change",
  {
    /** Increasing: orders changes that share a timestamp. */
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    qrCodeId: text("qr_code_id")
      .notNull()
      .references(() => qrCode.id, { onDelete: "cascade" }),
    previousUrl: text("previous_url"),
    newUrl: text("new_url").notNull(),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("destination_change_qr_idx").on(t.qrCodeId, t.changedAt.desc(), t.id.desc())],
);

/**
 * HEY-126: every short link ever issued, so a slug never goes to another code, even after its code or account is gone.
 * Only the slug is kept (no reference to the code, account or destination), so the reservation outlives both.
 * Written only by PostgreSQL (migration 0012): a trigger on qr_code reserves the slug in the same statement that inserts
 * a code with one or assigns one for the first time. Append-only: updates, deletes and truncation are refused.
 */
export const shortCodeReservation = pgTable("short_code_reservation", {
  shortCode: text("short_code").primaryKey(),
});

/**
 * HEY-153: an account's API key. Only a one-way verifier is stored (SHA-256 of the key's secret part) with the public
 * lookup id shown as its prefix; the full key exists only in the response that created it. Verification and
 * revocation build on this record (HEY-154). Deleting the account deletes its keys.
 */
export const apiKey = pgTable(
  "api_key",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The public part of the key (`hqk_<lookupId>_…`): shown as its prefix, and how a presented key is found. */
    lookupId: text("lookup_id").notNull().unique(),
    /** `sha256:<hex>` of the key's secret part. Never the key itself. */
    secretHash: text("secret_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** HEY-154: when the owner revoked the key (set once); a revoked key never authenticates again. */
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /** HEY-154: the last successful authentication with the key (failed and revoked attempts don't touch it). */
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [index("api_key_user_idx").on(t.userId, t.createdAt)],
);

/**
 * HEY-165: Idempotency-Key replays of the public API's create. One row per (account, operation, key), written in the
 * same transaction as the code it created: `requestHash` is the SHA-256 of the validated request, `response` the
 * original 201 body. Rows older than the retention window (24 h) are treated as absent and replaced.
 */
export const apiIdempotencyKey = pgTable(
  "api_idempotency_key",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    operation: text("operation").notNull(),
    key: text("key").notNull(),
    requestHash: text("request_hash").notNull(),
    qrCodeId: text("qr_code_id")
      .notNull()
      .references(() => qrCode.id, { onDelete: "cascade" }),
    response: jsonb("response").$type<{ id: string; status: "draft"; layouts: { id: string }[] }>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.operation, t.key] })],
);

/**
 * HEY-178: the public API's request budgets, one row per account and bucket (server/api/v1/rate-limit.ts). Counts in the
 * account's current window only; the next window overwrites the row, so the table never grows past accounts × buckets.
 */
export const apiRateLimit = pgTable(
  "api_rate_limit",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    bucket: text("bucket").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    count: integer("count").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.bucket] })],
);

/** One-time purchase of a static code. */
export const purchase = pgTable(
  "purchase",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The code it is for; empty for Static Packs (credits are the account's). */
    qrCodeId: text("qr_code_id").references(() => qrCode.id, { onDelete: "cascade" }),
    /** What was bought: a static code (with or without its Print Pack), a Print Pack add-on, or a Static Pack. */
    item: text("item").$type<PurchaseItem>().notNull().default("single_qr"),
    /** Design 7.3 / 7.4 itemized receipt: the lines charged, in this purchase's currency (minor units). */
    lines: jsonb("lines").$type<PurchaseLine[]>(),
    /**
     * The Checkout Session of the order's current attempt. HEY-88: a Single QR order exists (pending) before Stripe is
     * called, so it is empty until the first session is attached, and stays retryable if creating one fails.
     */
    stripeCheckoutSessionId: text("stripe_checkout_session_id").unique(),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    amountTotal: integer("amount_total").notNull(),
    currency: text("currency").notNull(),
    status: purchaseStatus("status").notNull().default("pending"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("purchase_user_idx").on(t.userId)],
);

export type PurchaseItem = "single_qr" | "single_qr_print_pack" | "print_pack" | "pack3" | "pack10";
export type PurchaseLine = { offer: "single" | "printPack" | "pack3" | "pack10"; amount: number };

/**
 * Design 4.8 Static Packs: the account's static credits. +n when a pack is paid, −1 when a credit unlocks a static code.
 * The balance is the sum; a credit spend references the code it unlocked (one per code).
 */
export const creditLedger = pgTable(
  "credit_ledger",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    delta: integer("delta").notNull(),
    /** pack3 / pack10: a pack's credits (+); unlock: one spent on a code (−1); refund: a refunded pack's unused credits (−). */
    reason: text("reason").$type<"pack3" | "pack10" | "unlock" | "refund">().notNull(),
    purchaseId: text("purchase_id").references(() => purchase.id, { onDelete: "set null" }),
    qrCodeId: text("qr_code_id").references(() => qrCode.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("credit_ledger_user_idx").on(t.userId),
    // A pack's credits once per purchase, and its refund removal once (HEY-100).
    uniqueIndex("credit_ledger_purchase_uq")
      .on(t.purchaseId)
      .where(sql`${t.reason} in ('pack3', 'pack10')`),
    uniqueIndex("credit_ledger_refund_uq")
      .on(t.purchaseId)
      .where(sql`${t.reason} = 'refund'`),
    // One credit per code: a code can't be unlocked with credits twice.
    uniqueIndex("credit_ledger_unlock_uq")
      .on(t.qrCodeId)
      .where(sql`${t.reason} = 'unlock'`),
  ],
);

/**
 * HEY-100: one Stripe refund (its id), applied once. `lines` are the order lines it refunds in full (by offer), from an
 * explicit allocation or a full refund of what's left; `outcome` is applied (entitlements changed accordingly) or
 * review (recorded, nothing changed: ambiguous or inconsistent, see `reason`).
 */
export const refund = pgTable(
  "refund",
  {
    id: text("id").primaryKey(),
    purchaseId: text("purchase_id").references(() => purchase.id, { onDelete: "set null" }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    amount: integer("amount").notNull(),
    currency: text("currency").notNull(),
    lines: jsonb("lines").$type<PurchaseLine["offer"][]>(),
    outcome: text("outcome").$type<"applied" | "review">().notNull(),
    reason: text("reason"),
    creditsRemoved: integer("credits_removed").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("refund_purchase_idx").on(t.purchaseId)],
);

/**
 * Design 4.8 monthly allowances of a plan: a static unlock or an included Print Pack, used in a billing period.
 * Counted per period start, so allowances reset with the plan's renewal and unused ones don't roll over.
 */
export const allowanceUse = pgTable(
  "allowance_use",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"static_unlock" | "print_pack">().notNull(),
    qrCodeId: text("qr_code_id")
      .notNull()
      .references(() => qrCode.id, { onDelete: "cascade" }),
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("allowance_use_user_idx").on(t.userId, t.kind, t.periodStart), uniqueIndex("allowance_use_code_uq").on(t.kind, t.qrCodeId)],
);

/** Dynamic plan subscription (mirrors Stripe; Stripe is the source of truth). */
export const subscription = pgTable(
  "subscription",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    stripeSubscriptionId: text("stripe_subscription_id").notNull().unique(),
    stripePriceId: text("stripe_price_id").notNull(),
    status: text("status").notNull(),
    activeCodeLimit: integer("active_code_limit").notNull(),
    /** Design 4.8 plans: Starter or Studio (monthly allowances and Dynamic slots). */
    plan: text("plan").$type<"starter" | "studio">().notNull().default("starter"),
    currentPeriodStart: timestamp("current_period_start", { withTimezone: true }),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    /** A cancellation is scheduled: Stripe's cancel_at_period_end, or a set cancel_at (what the Portal now sets). */
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    /** HEY-139: when a scheduled cancellation takes effect (Stripe's cancel_at), if Stripe gave one. */
    cancelAt: timestamp("cancel_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("subscription_user_idx").on(t.userId)],
);

/** Daily scan counters for dynamic codes (incremented by the redirect route). */
export const scanDaily = pgTable(
  "scan_daily",
  {
    qrCodeId: text("qr_code_id")
      .notNull()
      .references(() => qrCode.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.qrCodeId, t.day] })],
);

/** Uploaded logos and images (stored in S3). */
/**
 * HEY-83: an uploaded logo kept in private object storage (R2 / S3 / MinIO) under `storageKey`. Saved layouts refer to
 * it as `asset:<id>`, never by URL; it is read only through its owner's saved layouts. `sha256` lets every layout of an
 * account that uses the same file share one object; `lastUsedAt` is touched on every save that references it, and an
 * asset that no saved layout references is removed by cleanup once it hasn't been used for a while.
 */
export const asset = pgTable(
  "asset",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    storageKey: text("storage_key").notNull().unique(),
    contentType: text("content_type").notNull(),
    byteSize: integer("byte_size").notNull(),
    sha256: text("sha256"),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("asset_user_sha_uq")
      .on(t.userId, t.sha256)
      .where(sql`${t.sha256} is not null`),
  ],
);

/** Cache of rendered export files, keyed by a hash of the design + format + size. */
export const exportFile = pgTable(
  "export_file",
  {
    id: text("id").primaryKey(),
    layoutId: text("layout_id")
      .notNull()
      .references(() => qrLayout.id, { onDelete: "cascade" }),
    format: exportFormat("format").notNull(),
    pixelWidth: integer("pixel_width"),
    contentHash: text("content_hash").notNull(),
    storageKey: text("storage_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("export_file_hash_idx").on(t.layoutId, t.format, t.contentHash)],
);

/**
 * Permanent QR cleanup: storage objects to remove after their database rows were deleted for good (export files a
 * purged code owned exclusively). Queued in the same transaction as the delete, removed by the cleanup job; a failed
 * removal stays queued with its error and is retried later, so no object is forgotten.
 */
export const storageDeletion = pgTable("storage_deletion", {
  storageKey: text("storage_key").primaryKey(),
  reason: text("reason").notNull(),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Processed Stripe webhook events, for idempotency. */
export const webhookEvent = pgTable("webhook_event", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  processedAt: timestamp("processed_at", { withTimezone: true })
    .notNull()
    .default(sql`now()`),
});

/*
 * HEY-208: one "Test on your phone" attempt from Print Preview. The phone opens the test link (token) without signing
 * in; the preview that started it polls with its own key. Both are stored as SHA-256 hashes only. The attempt is bound
 * to what it tests: the layout and its saved revision, the print settings and finished size, the destination the code
 * opens and the test symbol's density. Expiry is computed from expires_at; a later attempt for the same preview
 * supersedes it. Test attempts never touch scan_daily.
 */
export const phoneTestStatus = pgEnum("phone_test_status", ["waiting", "scanned", "passed", "problem", "superseded"]);

export const phoneTest = pgTable(
  "phone_test",
  {
    id: text("id").primaryKey(),
    tokenHash: text("token_hash").notNull(),
    pollHash: text("poll_hash").notNull(),
    /** The owner, for a test of a saved layout; null for the public sample (Print Preview's guest view). */
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    qrCodeId: text("qr_code_id").references(() => qrCode.id, { onDelete: "cascade" }),
    layoutId: text("layout_id").references(() => qrLayout.id, { onDelete: "cascade" }),
    sample: boolean("sample").notNull().default(false),
    /** A hash of the guest's address, only to cap sample attempts. */
    clientHash: text("client_hash"),
    /** The layout's saved revision (its saved time) and the print settings tested; sizes in micrometres. */
    revision: text("revision").notNull(),
    settings: jsonb("settings").$type<{ scale: number; bleed: number; cropMarks: boolean; profile: string }>().notNull(),
    finishedWidthUm: integer("finished_width_um").notNull(),
    finishedHeightUm: integer("finished_height_um").notNull(),
    qrUm: integer("qr_um").notNull(),
    /** Modules per side of the test symbol and of the printed one (same unless the test link needed a larger version). */
    testModules: integer("test_modules").notNull(),
    printModules: integer("print_modules").notNull(),
    ecl: text("ecl").notNull(),
    /** Where the printed code leads, resolved when the attempt starts ("website", "dynamic", "hosted", "sample"). */
    destination: text("destination").notNull(),
    destinationKind: text("destination_kind").notNull(),
    status: phoneTestStatus("status").notNull().default("waiting"),
    /** What the phone reported (problem only): "hard_scan" or "wrong_page". */
    problem: text("problem"),
    /** "iPhone · Safari": from the phone's user agent when it opened the test page. */
    device: text("device"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    scannedAt: timestamp("scanned_at", { withTimezone: true }),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("phone_test_token_idx").on(t.tokenHash),
    index("phone_test_layout_idx").on(t.layoutId, t.createdAt),
    index("phone_test_client_idx").on(t.clientHash, t.createdAt),
  ],
);

/*
 * HEY-209 destination monitoring: after printing, the destinations of active Dynamic codes on a plan are checked on a
 * schedule (server/monitor). One monitor row per code holds its current state; checks, incidents and alert emails are
 * kept beside it. Every write that comes from a check names the monitor's lease and the destination revision it
 * probed, so overlapping runs, retries and a destination edit during a check never apply a stale result.
 */
export const linkMonitorStatus = pgEnum("link_monitor_status", ["pending", "ok", "failing", "down"]);
export const linkCheckOutcome = pgEnum("link_check_outcome", ["ok", "fail", "inconclusive"]);

export const linkMonitor = pgTable(
  "link_monitor",
  {
    qrCodeId: text("qr_code_id")
      .primaryKey()
      .references(() => qrCode.id, { onDelete: "cascade" }),
    /** The destination and its revision (qr_code.destination_revision) this state belongs to. */
    destination: text("destination").notNull(),
    revision: integer("revision").notNull(),
    status: linkMonitorStatus("status").notNull().default("pending"),
    /** Conclusive failures in a row for this revision (inconclusive checks neither add nor reset). */
    failures: integer("failures").notNull().default(0),
    /** When the current failing streak began (the first conclusive failure after a success). */
    failingSince: timestamp("failing_since", { withTimezone: true }),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    lastOutcome: linkCheckOutcome("last_outcome"),
    nextCheckAt: timestamp("next_check_at", { withTimezone: true }).notNull().defaultNow(),
    /** A run's claim: only the run holding this token may write the check's result, until lease_until. */
    leaseToken: text("lease_token"),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("link_monitor_due_idx").on(t.nextCheckAt)],
);

/** One check of a destination: what it answered, kept for the owner's "Recent checks" (pruned per code). */
export const linkCheck = pgTable(
  "link_check",
  {
    id: text("id").primaryKey(),
    qrCodeId: text("qr_code_id")
      .notNull()
      .references(() => qrCode.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    outcome: linkCheckOutcome("outcome").notNull(),
    /** The final HTTP status, when there was one. */
    httpStatus: integer("http_status"),
    /** A short machine reason: "http_404", "timeout", "dns", "tls", "too_many_redirects", "blocked", "rate_limited", … */
    reason: text("reason").notNull(),
    durationMs: integer("duration_ms").notNull(),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("link_check_code_idx").on(t.qrCodeId, t.checkedAt)],
);

/**
 * A confirmed outage of one destination revision: opened when the failure threshold is reached, closed by the first
 * successful check ("recovered"), a destination change ("fixed") or the code leaving monitoring ("ended"). At most one
 * open incident per code (partial unique index).
 */
export const linkIncident = pgTable(
  "link_incident",
  {
    id: text("id").primaryKey(),
    qrCodeId: text("qr_code_id")
      .notNull()
      .references(() => qrCode.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    destination: text("destination").notNull(),
    /** The failure that opened it (e.g. "http_404"), its HTTP status, and when the failing streak began. */
    reason: text("reason").notNull(),
    httpStatus: integer("http_status"),
    failingSince: timestamp("failing_since", { withTimezone: true }).notNull(),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closeReason: text("close_reason"),
  },
  (t) => [
    index("link_incident_code_idx").on(t.qrCodeId, t.openedAt),
    uniqueIndex("link_incident_open_uq")
      .on(t.qrCodeId)
      .where(sql`closed_at is null`),
  ],
);

/**
 * Alert emails as an outbox: one row per incident and kind ("down", "recovered"), so a retry, a second run or an
 * ambiguous send can never mail twice. Sent with Resend's idempotency key (the row's key) and claimed with a lease.
 */
export const monitorEmailStatus = pgEnum("monitor_email_status", ["pending", "sending", "sent", "failed", "cancelled"]);

export const monitorEmail = pgTable(
  "monitor_email",
  {
    id: text("id").primaryKey(),
    incidentId: text("incident_id")
      .notNull()
      .references(() => linkIncident.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    status: monitorEmailStatus("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    idempotencyKey: text("idempotency_key").notNull(),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    providerId: text("provider_id"),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("monitor_email_incident_kind_uq").on(t.incidentId, t.kind), uniqueIndex("monitor_email_key_uq").on(t.idempotencyKey)],
);

/*
 * HEY-210 QR placements: one source code printed in several places, each with its own Dynamic code (own short link and
 * scan count). A group is one batch, created all-or-nothing and identified by the owner's idempotency key, so a
 * retried submission returns the same group. Each placement is a full Dynamic qr_code; names are unique per source.
 */
export const placementGroup = pgTable(
  "placement_group",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    sourceQrCodeId: text("source_qr_code_id")
      .notNull()
      .references(() => qrCode.id, { onDelete: "cascade" }),
    idempotencyKey: text("idempotency_key").notNull(),
    /** The names asked for, normalized: the same key with other names is refused, never a second batch. */
    requestHash: text("request_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("placement_group_key_uq").on(t.userId, t.idempotencyKey), index("placement_group_source_idx").on(t.sourceQrCodeId)],
);

export const placement = pgTable(
  "placement",
  {
    /** The placement's own Dynamic code. */
    qrCodeId: text("qr_code_id")
      .primaryKey()
      .references(() => qrCode.id, { onDelete: "cascade" }),
    groupId: text("group_id")
      .notNull()
      .references(() => placementGroup.id, { onDelete: "cascade" }),
    sourceQrCodeId: text("source_qr_code_id")
      .notNull()
      .references(() => qrCode.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: integer("position").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("placement_source_name_uq").on(t.sourceQrCodeId, sql`lower(${t.name})`), index("placement_group_idx").on(t.groupId)],
);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

/**
 * HEY-210: the placements ZIP's files, one per placement code, layout and format, kept so a retry renders only what
 * failed. `revision` is the layout's saved time: an edit makes the stored file stale and it is rendered again.
 */
export const placementFileStatus = pgEnum("placement_file_status", ["ready", "failed"]);

export const placementFile = pgTable(
  "placement_file",
  {
    id: text("id").primaryKey(),
    qrCodeId: text("qr_code_id")
      .notNull()
      .references(() => qrCode.id, { onDelete: "cascade" }),
    layoutId: text("layout_id")
      .notNull()
      .references(() => qrLayout.id, { onDelete: "cascade" }),
    format: text("format").notNull(),
    revision: text("revision").notNull(),
    status: placementFileStatus("status").notNull(),
    name: text("name").notNull(),
    data: bytea("data"),
    error: text("error"),
    attempts: integer("attempts").notNull().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("placement_file_layout_format_uq").on(t.qrCodeId, t.layoutId, t.format)],
);

/*
 * HEY-211 Café Kit: one QR code with three print layouts (table tent, window sticker, counter card) and the owner's way
 * through the kit. The code and its layouts are ordinary rows (qr_code, qr_layout), so editing, Print Preview, the phone
 * test, monitoring, checkout and downloads are the existing ones; this row only remembers the path (an existing menu
 * link or a menu built in HeyQR), the step reached and the start request, so a reload or a second click never makes a
 * second kit.
 */
export const cafeKitPath = pgEnum("cafe_kit_path", ["link", "menu"]);

export const cafeKit = pgTable(
  "cafe_kit",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    path: cafeKitPath("path").notNull(),
    /** The kit's code: set when the link is entered or the menu is first saved; one kit per code. */
    qrCodeId: text("qr_code_id").references(() => qrCode.id, { onDelete: "set null" }),
    /** The furthest step reached (menu, brand, preview, review, done). */
    step: text("step").notNull(),
    /** The client's key for the request that started the kit: the same key returns the same kit. */
    startKey: text("start_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("cafe_kit_start_key_uq").on(t.userId, t.startKey),
    uniqueIndex("cafe_kit_qr_code_uq").on(t.qrCodeId),
    index("cafe_kit_user_idx").on(t.userId, t.updatedAt),
  ],
);

/** One piece of a kit revision: the layout it was applied to and its exact saved design at the time. */
export type KitRevisionPiece = { piece: string; layoutId: string; name: string; design: LayoutRecordDesign };

/*
 * HEY-218 layout history of a Café Kit: every saved design of its three pieces, never changed once written. The first
 * seasonal reprint saves the kit's design before it (launch); each reprint is the next number. The kit's layouts hold
 * the current design (the editor, Print Preview and the phone test use them); an older revision's files are drawn from
 * its own designs with the same QR records and links, so they stay downloadable. `requestKey` makes an apply safe to
 * repeat: the same key returns the same revision.
 */
export const cafeKitRevision = pgTable(
  "cafe_kit_revision",
  {
    id: text("id").primaryKey(),
    kitId: text("kit_id")
      .notNull()
      .references(() => cafeKit.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** 1, 2, … in the order saved. */
    number: integer("number").notNull(),
    /** launch, edited, winter, spring (KitRevisionLabel). */
    label: text("label").notNull(),
    pieces: jsonb("pieces").$type<KitRevisionPiece[]>().notNull(),
    requestKey: text("request_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("cafe_kit_revision_number_uq").on(t.kitId, t.number),
    uniqueIndex("cafe_kit_revision_key_uq").on(t.kitId, t.requestKey),
  ],
);

/*
 * HEY-213 Batch Studio. A template is a saved label design (the editor's layout record) with patterns for the QR
 * content, caption and file name; every save is a new revision, and a revision is never changed. A job is one batch
 * run: it points at the exact revision it launched with and holds its rows, each with the values, payload and file name
 * resolved at launch, so retries and downloads use the original input even after the template changes. Rows are
 * processed by the background worker (server/batch/worker.ts), claimed with a lease so concurrent or repeated runs never
 * do a row twice at once. Files and ZIPs live in private object storage under batch/<user>/<job>/.
 */
export const batchTemplate = pgTable(
  "batch_template",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** The latest revision number (1, 2, …). */
    revision: integer("revision").notNull(),
    ...timestamps,
  },
  (t) => [index("batch_template_user_idx").on(t.userId, t.updatedAt)],
);

export type BatchPatternsRecord = { kind: "url" | "text"; content: string; caption: string; filename: string };

export const batchTemplateRevision = pgTable(
  "batch_template_revision",
  {
    id: text("id").primaryKey(),
    templateId: text("template_id")
      .notNull()
      .references(() => batchTemplate.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    /** The label's design: the editor's versioned layout record (logos as private asset references, HEY-83). */
    design: jsonb("design").$type<LayoutRecordDesign>().notNull(),
    patterns: jsonb("patterns").$type<BatchPatternsRecord>().notNull(),
    /** Print settings that apply to a batch's files: PNG resolution for millimetre layouts. */
    pngDpi: integer("png_dpi").notNull().default(300),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("batch_template_revision_uq").on(t.templateId, t.revision)],
);

export const batchJobStatus = pgEnum("batch_job_status", ["running", "done", "partial"]);

export const batchJob = pgTable(
  "batch_job",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** A short number for people ("B-1043"), per account. */
    number: integer("number").notNull(),
    templateId: text("template_id")
      .notNull()
      .references(() => batchTemplate.id, { onDelete: "cascade" }),
    revisionId: text("revision_id")
      .notNull()
      .references(() => batchTemplateRevision.id, { onDelete: "restrict" }),
    format: text("format").$type<"svg" | "png">().notNull(),
    status: batchJobStatus("status").notNull().default("running"),
    /** The client's key for the launch request: the same key returns the same job. */
    idempotencyKey: text("idempotency_key").notNull(),
    sourceName: text("source_name").notNull(),
    total: integer("total").notNull(),
    skipped: integer("skipped").notNull().default(0),
    verified: integer("verified").notNull().default(0),
    failed: integer("failed").notNull().default(0),
    /** Retry rounds started (failed rows only, original input and revision). */
    retries: integer("retries").notNull().default(0),
    /** The ZIP of the job's current state, rebuilt after each round: files that verified plus manifest.csv. */
    zipKey: text("zip_key"),
    zipName: text("zip_name"),
    zipFiles: integer("zip_files"),
    zipPartial: boolean("zip_partial"),
    /** Finishing (counts, ZIP) is claimed with a lease, so two workers never build it at once. */
    finishToken: text("finish_token"),
    finishUntil: timestamp("finish_until", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("batch_job_idempotency_uq").on(t.userId, t.idempotencyKey),
    uniqueIndex("batch_job_number_uq").on(t.userId, t.number),
    index("batch_job_user_idx").on(t.userId, t.createdAt),
    index("batch_job_status_idx").on(t.status),
  ],
);

export const batchRowStatus = pgEnum("batch_row_status", ["pending", "processing", "verified", "failed"]);

export const batchRow = pgTable(
  "batch_row",
  {
    id: text("id").primaryKey(),
    jobId: text("job_id")
      .notNull()
      .references(() => batchJob.id, { onDelete: "cascade" }),
    /** Order in the batch (0-based) and the row's number in the owner's sheet (header = row 1). */
    position: integer("position").notNull(),
    sheetRow: integer("sheet_row").notNull(),
    /** The original ID and every mapped value, as launched. */
    itemId: text("item_id").notNull(),
    values: jsonb("values").$type<Record<string, string>>().notNull(),
    payload: text("payload").notNull(),
    caption: text("caption").notNull(),
    filename: text("filename").notNull(),
    status: batchRowStatus("status").notNull().default("pending"),
    /** Why the last attempt failed (a stable code: decode_mismatch, undecodable, render_failed, storage_failed, …). */
    error: text("error"),
    decoded: text("decoded"),
    attempts: integer("attempts").notNull().default(0),
    /** The retry round that verified the row (0: the first run). */
    round: integer("round"),
    leaseToken: text("lease_token"),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    fileKey: text("file_key"),
    bytes: integer("bytes"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("batch_row_position_uq").on(t.jobId, t.position),
    index("batch_row_claim_idx").on(t.status, t.leaseUntil),
    index("batch_row_job_status_idx").on(t.jobId, t.status),
  ],
);

/*
 * HEY-215 dish availability of a Hosted Menu: one row per dish the owner has marked, keyed by the code and the dish's
 * stable id (never its name or position), so a dish is the same across a schedule's menus and language versions that
 * keep its id, and two dishes with the same name stay distinct. It lives outside the menu's content: a quick "Sold
 * out" never publishes draft edits, and publishing a new version never resets it. No row means available.
 */
export const menuDishAvailability = pgTable(
  "menu_dish_availability",
  {
    qrCodeId: text("qr_code_id")
      .notNull()
      .references(() => qrCode.id, { onDelete: "cascade" }),
    dishId: text("dish_id").notNull(),
    soldOut: boolean("sold_out").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.qrCodeId, t.dishId] })],
);

/* ───────────── Relations ───────────── */

export const userRelations = relations(user, ({ many }) => ({
  qrCodes: many(qrCode),
  purchases: many(purchase),
  subscriptions: many(subscription),
}));

export const qrCodeRelations = relations(qrCode, ({ one, many }) => ({
  owner: one(user, { fields: [qrCode.userId], references: [user.id] }),
  layouts: many(qrLayout),
  purchases: many(purchase),
  scans: many(scanDaily),
}));

export const qrLayoutRelations = relations(qrLayout, ({ one }) => ({
  qrCode: one(qrCode, { fields: [qrLayout.qrCodeId], references: [qrCode.id] }),
}));

export const purchaseRelations = relations(purchase, ({ one }) => ({
  qrCode: one(qrCode, { fields: [purchase.qrCodeId], references: [qrCode.id] }),
  user: one(user, { fields: [purchase.userId], references: [user.id] }),
}));

export const scanDailyRelations = relations(scanDaily, ({ one }) => ({
  qrCode: one(qrCode, { fields: [scanDaily.qrCodeId], references: [qrCode.id] }),
}));
