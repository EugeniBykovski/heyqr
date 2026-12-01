# Architecture

One Next.js application serves the public editor, the account area, payments, exports, dynamic redirects,
the API and (later) admin. The QR engine is a separate workspace package so the same code renders the
on-screen preview, the paid server-side files and, later, a public npm/API client.

```
heyqr/
├─ packages/qr-core/          @heyqr/qr-core — pure TS QR engine (no DOM, no Node APIs in the main entry)
│  ├─ src/encode.ts           QR encoder (versions 1–20, ECL L/M/Q/H, masks)
│  ├─ src/render.ts           styled SVG (8 module shapes, 5 eye frames, 5 eye balls, logo/text plates) + scan check
│  ├─ src/compose.ts          layouts: code only, caption, vertical/horizontal cards, 8 frames
│  ├─ src/payload.ts          9 content types → payload strings (Wi-Fi, vCard 3.0, VEVENT, …)
│  ├─ src/raster.ts           Node only: SVG → PNG (resvg)          → "@heyqr/qr-core/raster"
│  └─ src/verify.ts           Node only: ZXing decode at 3 sizes    → "@heyqr/qr-core/verify"
├─ messages/<locale>.json     UI copy (English is the source and fallback)
├─ drizzle/                   generated SQL migrations
└─ src/
   ├─ app/                    routes only (thin): pages, route handlers, layouts
   │  ├─ [locale]/…           localized pages (home, pricing, sign-in, create, create/export, dashboard…)
   │  ├─ api/auth/[...all]    Better Auth
   │  ├─ api/stripe/webhook   Stripe events (signature-verified, idempotent)
   │  ├─ api/export/[layoutId] paid PNG/SVG, issued only after the entitlement check
   │  ├─ api/uploads/presign  presigned S3 PUT for logos
   │  └─ r/[code]             dynamic-code redirect + scan counter (after())
   ├─ widgets/                page sections composed from features (site header, footer, scans chart)
   ├─ features/               user interactions (qr-editor, checkout, auth, language switch, destination form)
   ├─ entities/               domain models and their UI (qr: design model, content forms, preview)
   ├─ shared/                 ui (shadcn primitives), lib (cn, auth client, providers), config
   ├─ server/                 server-only: db, auth, billing, email, storage, qr services, server actions
   ├─ i18n/                   locale registry, routing, navigation, request config
   ├─ env.ts                  validated environment (server vs NEXT_PUBLIC_*)
   └─ proxy.ts                locale negotiation (Next 16 "proxy", formerly middleware)
```

## Layer rules

`app → widgets → features → entities → shared`. Imports only point right. `server/` is importable from
`app`, server components and server actions only (every module starts with `import "server-only"`;
action files use `"use server"`). Each slice exposes one `index.ts`.

`package.json` declares the project's modules free of side effects (`"sideEffects": ["*.css"]`), so the bundler
drops a slice's unused exports: a page that imports one component from `@/entities/qr` or `@/features/qr-editor`
doesn't ship the rest of the slice to the browser. A module that must run when imported for its effects alone
(`import "./x"`) has to be listed there.

## Key flows

**Editing (guest or signed in).** `features/qr-editor` keeps an `EditorDesign` in localStorage,
converts it with `designToLayout` and renders the preview with `composeLayout` from qr-core. The scan
check (`ScanReport`) runs on every change; the Download button is disabled while it fails.

**Saving.** Download → Google sign-in (if needed, returns to `/create?resume=1`) → `saveDraft` server
action → `qr_code` + `qr_layout` rows → `/create/export`.

**Paying.** `startCheckout` creates a Stripe Checkout session (payment for static, subscription for
dynamic). The webhook marks the purchase paid / mirrors the subscription and assigns the short code.
The client never decides entitlement.

**Downloading.** `GET /api/export/[layoutId]?format=png|svg` → session → ownership → `canDownload`
→ compose → embed uploaded images → (PNG) resvg → `Content-Disposition: attachment`. Before payment
the site shows only a watermarked on-screen preview.

**Phone test (HEY-208).** Print Preview's "Test on your phone" starts an attempt (`POST /api/phone-test`) bound on
the server to the layout's saved revision, the print settings and finished size, the destination the printed code opens
and the test symbol's density (`phone_test`, hashed token and poll key, 10 minutes). The test code is the same layout
drawn with `/r/t/<token>` at the printed code's QR version (`minVersion`). The phone page reads the attempt without
changing it; its script reports "seen" and its buttons answer (`POST /api/test-scan/<token>`, first answer wins). The
destination opens directly, never through `/r/<code>`, so test traffic never reaches `scan_daily`. A retry supersedes
the waiting attempt; a later edit, size or destination change shows the result as out of date.

**Destination monitoring (HEY-209).** Vercel Cron calls `/api/cron/link-monitor` every 5 minutes. The run claims
due monitors (`link_monitor`, leased), re-checks eligibility (active Dynamic website code on a plan), probes each
destination with the SSRF-safe client (`server/monitor/probe.ts`) and writes the result only for the destination
revision it checked. Two conclusive failures in a row open an incident (`link_incident`) and queue one alert in the
email outbox (`monitor_email`, Resend idempotency keys). A destination change reschedules the monitor in the same
transaction. Checks never run in the scan's redirect and never touch `scan_daily`. Policy: `docs/MONITORING_LINKS.md`.

**QR placements (HEY-210).** `/dashboard/qr/<id>/placements` turns one Dynamic website code into several, one per
place it is printed: `POST /api/placements/<id>` creates them all or none in one transaction that locks the account row
first (as activation does), checks the plan's Dynamic slots (`accountUsage`, the source counts while active) and is
keyed by an idempotency key (`placement_group`). Each placement is a full active Dynamic code (`placement`) with its own
short link, a copy of the source's layouts and destination. `POST …/files` renders each placement's PNG and SVG through
`renderExport` under `canDownload` and keeps them (`placement_file`), so a retry renders only what failed; `GET …/zip`
serves the ready ones. Scans by placement read `scan_daily` by UTC day. Hosted pages aren't supported as sources.

**Café Kit (HEY-211).** `/cafe-kit` shows the Little Fern Café example (demo data, never saved) and two ways in. An
existing menu link (`/cafe-kit/link`) makes one Dynamic website code with the three piece layouts (table tent
100 × 140 mm, window sticker from a 90 mm code in the circle frame, counter card 148 × 105 mm; `entities/cafe-kit`); a
menu built in HeyQR (`/cafe-kit/menu`) opens the existing Hosted Menu editor in kit mode (`/create?…&kit=`), whose
"Publish menu and return" saves the menu as the kit's code and publishes it the usual way (live, plan slot or trial;
otherwise saved until checkout). `cafe_kit` remembers the path, the step and the start request's key, so a reload,
sign-in or retry continues the same kit. Logo and colours are ordinary layout saves; Print Preview and the phone test
are the existing ones per layout (`from=cafe-kit`). Review and checkout come from one pure plan
(`server/cafe-kit/checkout-plan.ts`) that orders the existing steps (activate, trial, unlock, included Print Pack,
Stripe) the way Export does; Stripe returns to `/cafe-kit/<kit>/checkout`. One Print Pack covers the three pieces
because they share one code. `GET /api/cafe-kit/<kit>/zip` serves the ten files under the Print Pack entitlement.

**Dynamic redirect.** `/r/[code]` looks up the code, redirects with 302 + `no-store`, and increments
`scan_daily` after the response is sent.

## Data model

`user`, `session`, `account`, `verification` (Better Auth) · `qr_code` (content, model, status, short
code, destination) · `qr_layout` (design JSON) · `purchase` · `subscription` · `scan_daily` · `asset`
· `export_file` (render cache) · `webhook_event` (idempotency).

## Styling

Tailwind utility classes in `className` only. Tokens live in `src/app/globals.css` (`@theme`):
primitives (ink, violet) → semantic tokens (`bg-surface`, `text-muted-foreground`, `bg-primary`) →
type roles (`text-display` … `text-micro`). ESLint rejects hex colours and the default palette in
`className`. Primary buttons use the violet hover pulse from the design.

## Environment and secrets

`src/env.ts` validates every variable at startup. Only `NEXT_PUBLIC_*` values reach the browser.
SDK clients (Stripe, Resend, S3) are created lazily, so `SKIP_ENV_VALIDATION=1 pnpm build` works in CI.
