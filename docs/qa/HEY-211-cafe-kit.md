# HEY-211 · Café Kit

Branch `HEY-211-cafe-kit` from main `24d281a` (which already contains HEY-208 `faffc16`/`725b5b5`
via #164, HEY-209 `a623ec7`/`2acd8f7` via #165 and HEY-210 `a3a88b1`/`d0824fa` via #166), accepted code `26ea26d`. Run on 2026-12-01
against a local production build, a local QA database, a fake S3 store, local menu servers and Stripe in **test mode**
(Stripe CLI forwarding webhooks). Jira HEY-211 couldn't be read (the Atlassian connector has no access to that site);
acceptance follows the request and the design frames HEY-211 · 1–14, PR-10–12 and the Café Kit and entitlements
handoffs.

**Verdict: PASS locally.**

## Acceptance

| Check                                                                                                      | Result     |
| ---------------------------------------------------------------------------------------------------------- | ---------- |
| Lint (0 errors), format, typecheck, `pnpm test` (1,340), `pnpm test:db` (282), build                       | PASS       |
| Unit: kit pieces (sizes, brand, caption fallback, contrast), checkout plan (9 paths), frame rules          | PASS 17    |
| PostgreSQL: start keys and races, one code per kit, menu re-publish, forward steps, kind/link locks, owner | PASS 7/7   |
| End to end, production build, Stripe test mode                                                             | PASS 52/52 |
| Landing, link, menu, brand, preview, review, done at 390 (WebKit), 834, 1440 in en, de, ar, ru; RTL        | PASS 84/84 |

### External menu link (no plan, Stripe test checkout)

- **Entry:** an invalid link shows the editor's own message and starts nothing. A valid link is checked, and the phone
  shows the real page. A site that sends X-Frame-Options and CSP `frame-ancestors 'none'` gets an honest "doesn't
  allow previews" note and a link instead of an empty frame.
- **Creation:** a double click makes one kit, which is one Dynamic draft with the three layouts.
- **Phone test before purchase:** passes on the table tent. The window sticker shows its own untested state, and
  the kit shows the result on the tent only. After a colour change the tent's result shows as out of date. The test
  added no scans.
- **Review:**
  - Exact finished sizes and sizes with bleed: 106 × 146, 151.8 × 151.8 and 154 × 111 mm.
  - The 10 files and the Dynamic plan requirement.
  - Starter $9.00/month and the Print Pack $2.99 on separate lines, $11.99 due today.
  - Switching to Static shows Single QR + Print Pack = $7.98 with nothing recurring, then back to Dynamic.
- **Stripe test Checkout (card 4242):** the webhook started Starter, issued the short link and unlocked the Print
  Pack. The page returned to done.
- **ZIP:** 10 files. PNGs at 1181×1654, 1722×1722 and 1748×1240 px (300 dpi). SVGs at 100×140, 145.8×145.8 and
  148×105 mm. Print PDFs have the TrimBox at the finished size and a 3 mm BleedBox. The specifications sheet has 3
  pages. All 6 PNG and SVG files decode to the same short link.
- **Scan and monitoring:** scanning opens the menu link and counts one scan. A link-monitor run shows "Link OK" and
  adds no scan.
- **Repeat download:** the ZIP again, review again ("Already purchased") and each piece's PNG through `/api/export`.
  No new purchase, allowance use or subscription.
- **Access:** another account gets 404 for the ZIP and the Not found page for kit pages, with none of the kit's data.
  Signed out, the ZIP answers 401 and pages go to sign-in.

### Hosted Menu (Studio account, included Print Pack)

- **Builder:** the existing Hosted Menu editor opens with the kit banner and "Publish menu and return".
- **Reload and cancel:** a reload keeps the menu. Leaving the builder keeps the same kit.
- **Publish:** uses one Studio slot, then returns to the kit with "Menu published at …". Publishing again updates the
  same code: still one kit and one code.
- **Review and confirm:** the Studio plan line and "Included · 5 of 5 left", $0.00 due. Confirm (a double click
  too) used exactly one allowance, with no payment.
- **Done:** monitoring is reported as not applicable to a HeyQR-hosted page.
- **ZIP:** 10 files with the same sizes, decoding to the menu's short link. That link opens the published menu (and
  counts one scan).
- **Repeat download:** no new allowance use or purchase.

### Hosted Menu without a plan

- **Publish:** the menu is saved but not published, and the kit explains why: publishing needs an active Dynamic
  plan. Preview says the phone test opens once the menu is published.
- **Review:** shows the plan requirement, Starter, and the 7-day trial option.
- **Cancelled checkout:** Stripe's "Back to HeyQR" returns to review with "Checkout cancelled". The kit is intact:
  same code, still a draft, no subscription.
- **Sign-in:** signed out, the kit's builder link goes through sign-in and back to the same kit.

## Notes and deviations

- **Trial:** HeyQR's trial is the existing card-free 7-day account trial, not delayed billing on a Stripe
  subscription. The review offers it as a separate choice ("Start the trial and pay the Print Pack"). Paying Starter
  checks out the subscription and the Print Pack together, as Export does.
- **Print profile:** the PDFs use the Print Pack defaults: sRGB, 3 mm bleed and crop marks. The design mentions CMYK.
  The CMYK profiles stay available per piece in Print Preview.
- **Kit ZIP file names:** plain ASCII, because macOS `unzip` can't create UTF-8 names. The existing "Download all"
  ZIP uses UTF-8 names and has the same limitation (not changed here).
- **Captions in other languages:** printed captions fall back to English in ar, hi, th, ja, ko and zh. The print
  font covers Latin and Cyrillic only.
- **Status codes:** kit pages stream (the locale's `loading.tsx`), so "not found" and "sign in" arrive as a 200
  response with Next's not-found page or redirect, the same as other account pages.
- **Scope:** the homepage section stays with HEY-212. Placements are only linked (HEY-210).

## Pending

1. **Production:**
   1. Apply migrations `0023`–`0025` in order (`0023` is still pending from HEY-209).
   2. Deploy.
   3. Repeat both paths with a test account and Stripe test mode.
2. Native-speaker review of the new strings (machine-assisted).
