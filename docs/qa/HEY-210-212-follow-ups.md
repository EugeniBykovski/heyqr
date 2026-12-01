# HEY-210 – HEY-212 follow-ups

Branch `HEY-212-cafe-kit-journey`. Run on 2026-12-01 against a local production build, a local QA database, a fake S3
store, a local menu server and Stripe in **test mode** (Stripe CLI forwarding webhooks).

## Results

| #   | Item                                                                    | Result                                   | Commit    |
| --- | ----------------------------------------------------------------------- | ---------------------------------------- | --------- |
| 1   | `/pricing#compare` link (Placements no-plan card, link monitoring card) | PASS                                     | `7bf3bcb` |
| 2   | "Download all" ZIP file names                                           | PASS                                     | `75b3e31` |
| 3a  | Café Kit Static checkout (Single QR + Print Pack)                       | PASS                                     | —         |
| 3b  | Café Kit Trial checkout (card-free trial + Print Pack)                  | PASS                                     | —         |
| 4   | Guest → Café Kit → sign-in → back, both entry points                    | PASS, with a fixture for the Google leg  | —         |
| 5   | Production status, read-only                                            | `0025` NOT applied; cron run unconfirmed | —         |

1. **Plan comparison links.** Both links now point at `#pr-cmp`, the plan comparison. The comparison and monthly-plan
   headings keep clear of the sticky header. Clicking either link at 390 (WebKit) and 1440 (Chromium) lands with the
   heading 144 px from the top, below the 61 px header.
2. **ZIP names.**
   - **What failed:** macOS's command-line `unzip` (Info-ZIP 6.00 with Apple's changes) ignores the UTF-8 name flag
     and creates no file for a name with an accent or another script, whatever the locale. `ditto -x -k`, the
     engine behind Archive Utility, extracts them correctly.
   - **The fix:** every ZIP (Download all, the Café Kit ZIP and the placements ZIP) now uses one namer. Names are
     ASCII with the extension kept, fall back to `qr-code` when no Latin letter is left, and get a numbered suffix
     when two names match after normalization, compared without case. Cache keys changed, so ZIPs stored under the
     old names aren't served.
   - **Verified:** a code with 6 layouts, including "Café menu", "Cafe menu", "CAFE MENU", "Визитка" and
     "東京 · メニュー". Both PNG and SVG ZIPs list 6 unique ASCII names, and all 6 files extract with
     `/usr/bin/unzip` and with `ditto`.
3. **Checkouts** (Stripe test mode, card 4242):
   - **Static:**
     - The review shows Single QR $4.99 and Print Pack $2.99, $7.98 due, nothing recurring.
     - Stripe Checkout shows the same two one-time items with a $7.98 total, and Stripe's session record says
       499 + 299 cents.
     - One paid `single_qr_print_pack` order ($7.98). The code is bought, and its Print Pack unlocked.
     - The ZIP has 10 files.
     - Reopening the kit shows "Already purchased"; downloading again adds no order.
   - **Trial:**
     - The review offers the 7-day trial without a card. Stripe Checkout shows only the Print Pack, $2.99, with no
       plan line.
     - The trial started (7 days), the code is live as the trial's test code, and one paid `print_pack` order
       ($2.99). No subscription was created.
     - The ZIP has 10 files.
     - Reopening shows "Already purchased"; the trial isn't restarted and nothing is charged again.
     - A second kit on the account doesn't offer the trial again.
   - **Homepage wording:** "Print Pack: $2.99 once per QR", "Single QR $4.99" and "7-day Starter trial (no card)"
     match what Stripe charged.
4. **Sign-in round trip.**
   - **Real, stopped at Google:** guest → `/sign-in?next=/cafe-kit/link` or `/cafe-kit/menu`, then Better Auth's
     `sign-in/social` request with that `callbackURL` and the redirect to Google (`redirect_uri`
     `/api/auth/callback/google`, with a `state`).
   - **Fixture:** a seeded session stood in for Google's answer, and the callback URL landed on the right page.
     Google OAuth is the only sign-in method, and no test Google account was available.
   - **Builder link:** signed out, the menu builder link (`/create?…&kit=`) goes to sign-in and back to the same kit.
5. **Production** (read-only: the public health endpoint and GitHub's public API):
   - **`/api/health`:** `ok: false`, migrations applied 25 of 26 expected, missing table `cafe_kit`.
   - **Migrations:** `0023_link_monitor` and `0024_placements` are applied (only `cafe_kit` is missing from the schema
     check). `0025_cafe_kit` is not applied.
   - **Workflow run:** the last Production database run was 2026-12-01 15:15 UTC, `workflow_dispatch` on main
     `24d281a` (before HEY-211), success.
   - **Deployed commit:** the live homepage shows the first HEY-212 section, so production runs main `ab92f1c` or
     later. GitHub's newest production deployment record is `24d281a`; Vercel's own record wasn't available.
   - **Link-monitor cron:** no confirmed successful production run. That needs Vercel logs or a production database
     read.

## Design gaps and tracking

- **Café Kit print profile:** the kit's ZIP uses the Print Pack defaults (sRGB, 3 mm bleed, crop marks). The design
  shows CMYK. CMYK profiles stay available per piece in Print Preview (`/print?…&from=cafe-kit`). This is a design gap,
  not a defect.
- **Café dashboard link:** the "Open the café dashboard" link on the done page belongs to HEY-214 and is tracked there.
- **Trial and pricing:** the existing trial and pricing rules are kept. The trial is card-free, and paying Starter
  checks out the subscription with the Print Pack.

## Pending (needs separate authorization)

1. Apply `0025_cafe_kit` in production with the Production database workflow on current main. Until then, every
   signed-in Café Kit step fails and `/api/health` answers not ready.
2. Confirm a successful production run of the link-monitor cron in Vercel.
3. Deploy this branch's commits once merged.
