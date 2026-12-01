# HEY-209 · Destination monitoring

Branch `HEY-209-destination-monitoring`, base `5c46c8e` (main), accepted code `a623ec7`. Run on 2026-12-01 against a
local dev server, a local QA database, a local destination server and the development mail sink (no email was sent).
Jira HEY-209 couldn't be read (the Atlassian connector has no access to that site); acceptance follows the request
text and the design frames HEY-209 · 1–7, the phone/alert screens and the Café Kit and entitlements handoffs.

**Verdict: PASS locally. Production migration, cron and smoke test are pending.**

## Policy

Documented in `docs/MONITORING_LINKS.md`:

- Cadence: every 10 minutes, 5 after a single failure.
- Alerts: two conclusive failures in a row open an incident with one email. This is the design's rule; the sample
  email's "3 checks in a row" is only an example.
- Inconclusive answers (checker blocked or rate-limited) never count.
- Scheduler: Vercel Cron every 5 minutes, with `CRON_SECRET`.

## Acceptance

| Check                                                                                                                                                                                                                                    | Result     |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Lint (0 errors), format, typecheck, `pnpm test` (1,321), `pnpm test:db` (266), build                                                                                                                                                     | PASS       |
| Probe: blocked ranges (IPv4/IPv6, mapped, NAT64), rebinding names, schemes, ports, credentials, redirects into private networks / metadata / HeyQR `/r/`, redirect limit and loops, timeout, response cap, classification                | PASS 40/40 |
| State machine on PostgreSQL: sequence, inconclusive, early recovery, overlapping runs and lost leases, destination edit in flight, fixed by edit, leaving monitoring, email outbox retries / unknown outcome / concurrency, scan counter | PASS 10/10 |
| Display states and scan-link matcher                                                                                                                                                                                                     | PASS       |
| Controlled end-to-end run (cron route, real destination server, mail sink), twice                                                                                                                                                        | PASS 17/17 |
| Cron route: no header 401, wrong secret 401                                                                                                                                                                                              | PASS       |
| My QR codes, QR details and Pricing at 390 (WebKit iPhone profile) / 834 / 1440 in en, de, ar, ru: no overflow, actions fit, RTL                                                                                                         | PASS 44/44 |

The end-to-end run, in order:

1. Healthy.
2. One failure: Not responding, no email.
3. Second failure: Link down, one email naming the code and what happened, linking to `/dashboard/qr/<id>?edit=destination#destination`.
4. Another failure while three runs overlapped: one check, no duplicate email.
5. Recovery: Back up, with one "works again" email.
6. 403 and 429 answers: still Link OK, no email.
7. A new outage: a second incident, and its email in the owner's language (ru).
8. A destination edit through the real editor while a slow check was in flight: the old result was discarded, no stale alert.
9. The new destination's first check: the incident closed as fixed, no extra email.
10. Background checks left the scan count unchanged; the printed `/r/` link redirected to the new destination and that real scan counted.

## Pending

1. Production: apply migration `0023_link_monitor`, set `CRON_SECRET` (Vercel Production), make sure the project is on
   a plan that runs 5-minute cron jobs (Hobby runs them once a day), deploy, then check the cron logs.
2. Smoke test in production with a test account and test recipient: a page you control answering 404 for two runs
   (one email), then 200 (one recovery email).
3. Resend: the idempotency key path is exercised against the development mail sink only; a real Resend send with a
   repeated key is part of the smoke test.
4. Native-speaker review of the new strings (machine-assisted).
5. Later scope, not built: fallback destinations, faster Studio checks, longer history, Henny email artwork, "Check
   again now". Checks run from one region (the design mentions two).
