# HEY-210 · QR placements

Branch `HEY-210-placements`, base `95efc7f` (main), accepted code `a3a88b1`. Run on 2026-12-01 against a local
production build, a local QA database and a local destination server standing in for the menu. Jira HEY-210 couldn't
be read (the Atlassian connector has no access to that site); acceptance follows the request text and the design frames
HEY-210 · 1–9, PR-20, PR-21 and the Café Kit and entitlements handoffs.

**Verdict: PASS locally.**

## Scope notes

- **Sources:** Dynamic codes with a web destination. Hosted pages (a menu built in HeyQR) aren't supported yet, because
  each placement would need its own copy of the page. The page explains this; HEY-210 uses an external menu URL.
- **Destination:** copied at creation, so each placement can be changed on its own later. The design's "changeable for
  all at once" isn't built.
- **Files:** each placement's PNG and SVG of every layout. Print Pack files keep their own rules and aren't in the ZIP.

## Acceptance

| Check                                                                                                                                                                                                   | Result     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Lint (0 errors), format, typecheck, `pnpm test` (1,323), `pnpm test:db` (275, twice), build                                                                                                             | PASS       |
| PostgreSQL: Starter limit, copies, idempotency, row problems, Studio capacity, concurrency with activation, ownership and unsupported sources, ZIP files' partial failure and retry, scans by placement | PASS 9/9   |
| End to end, production build                                                                                                                                                                            | PASS 29/29 |
| Placements page at 390 (WebKit, iPhone profile), 834 and 1440 in en, de, ar, ru: wizard at the limit, ZIP partial state, report; no overflow, RTL                                                       | PASS 24/24 |

The end-to-end run covered:

- **Entry and validation:** the entry point on QR details; row errors for an empty and a duplicate name.
- **Creation:** a slot meter of 1 in use, 4 available, 3 required. Table 01, Window and Packaging became three active
  Dynamic codes with their own links and the menu destination; the source kept its link.
- **ZIP:** one placement's render failed and the ZIP downloaded with the 4 ready files, Packaging marked failed. Retry
  rendered only Packaging's 2 files, with slots and links unchanged, and the complete ZIP has 6 safely named files.
- **Decoding:** every PNG and SVG decoded to its own placement's short link. Following each link opened the menu and
  raised only that placement's count; the source's scans were untouched.
- **Report:** last 7 days, a custom October range with zero-scan placements, and a no-data period.
- **Starter limit:** the source plus 4 placements used 5 slots. A fifth was shown at the limit (keep fewer, free slots,
  Studio) and refused by the server with 409, nothing created.
- **Duplicates and races:** the same submission twice at once gave one group (201, then 200). Two batches racing for
  the last slot gave 201 and 409.
- **Access:** another account got 404 for create, files and ZIP; signed out got 401.
- **Studio:** 25 slots from the plan.
- **Analytics exclusion:** a HEY-208 phone test of a placement and a HEY-209 monitor run left placement scans unchanged.

## Pending

1. Production: apply migration `0024_placements` (it needs `0022` and `0023` first), deploy, and repeat the main
   journey with a test account.
2. Native-speaker review of the new strings (machine-assisted).
3. Later scope: hosted-page placements, a group-wide destination change, Print Pack files in the ZIP.
