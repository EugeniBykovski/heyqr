# Destination monitoring (HEY-209)

After printing, HeyQR checks where each active Dynamic QR code leads and emails the owner when the link is down.
Code: `src/server/monitor/` (probe, state machine, scheduled run), `src/app/api/cron/link-monitor/route.ts`, the
dashboard widget `src/widgets/link-monitor/`.

## What is monitored

Active Dynamic codes with a website destination and a short link, not taken down, whose owner has a **Starter or
Studio plan** (`accessSubscription`, the rule the short link itself uses). Not monitored: hosted pages (the platform
serves them), paused, deleted, draft or inactive codes, codes live on the free trial only, and static codes. Each run
re-checks eligibility before probing; a code that leaves monitoring closes its open incident quietly (no email).

## Schedule

| Setting                   | Value                                                                                    |
| ------------------------- | ---------------------------------------------------------------------------------------- |
| Scheduler                 | Vercel Cron, `vercel.json`: `GET /api/cron/link-monitor`, `*/5 * * * *`                  |
| Authentication            | `Authorization: Bearer $CRON_SECRET` (required in production, 32+ chars)                 |
| Cadence per code          | every 10 minutes; 5 minutes after a single failure                                       |
| Run budget                | about 45 s of checks (batches of 20, 5 at a time), then alert emails; `maxDuration` 60 s |
| Check timeout / redirects | 10 s for the whole chain, at most 5 redirects, at most 64 KB read                        |

Vercel's Hobby plan runs cron jobs once a day at most; the 5-minute schedule needs the Pro plan. Overlapping runs are
safe: due monitors are claimed with `FOR UPDATE SKIP LOCKED` and a lease, and a result is written only by the lease
holder and only if the code still has the destination revision that was checked.

## Failure policy

| Answer                                                                                                                                                                                                 | Outcome                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------- |
| 2xx (after redirects)                                                                                                                                                                                  | OK                                       |
| 404, 410, any 5xx (except 503 with `Retry-After`), unknown domain, connection refused or reset, timeout, TLS error, too many redirects                                                                 | **failure**                              |
| 401, 403, 407, 429, 503 with `Retry-After`, `cf-mitigated`, any other 4xx; a temporary DNS error, our own network; refused targets (private networks, other ports or schemes, HeyQR's own `/r/` links) | inconclusive: never counts, never resets |

**Two** conclusive failures in a row of the same destination revision open an incident and send one "link down" email
(the design's rule: "One failure: temporarily unavailable, no alert. Two consecutive failures: down, one email per
incident"; the sample email's "3 checks in a row" is an example, not the rule). The first success closes it:
"recovered" with one "works again" email, or "fixed" (no email) when the owner changed the destination. A later outage
opens a new incident. A "down" email still unsent when the link comes back is cancelled.

## Emails

An outbox (`monitor_email`): one row per incident and kind, claimed with a lease, sent through Resend with the row's
idempotency key (`link-down:<incident>` / `link-recovered:<incident>`), so retries, overlapping runs and a send with an
unknown outcome reach the owner once. Failed sends retry after 1, 2, 4, 8 and 16 minutes, six attempts in all. Emails
are in the language the owner last used on their codes (`user.locale`), English otherwise, and link to the signed-in
destination editor (`/dashboard/qr/<id>?edit=destination#destination`).

## Network safety (SSRF)

`src/server/monitor/probe.ts`: http/https on ports 80 and 443 only, no credentials in the address; every resolved
address must be public (private, loopback, link-local, CGNAT, reserved, documentation, multicast and IPv4-mapped or
NAT64 forms are refused) and the socket connects to the checked address; each redirect target is checked again; HeyQR's
own short links are never requested, so a check can't count as a scan. Checks run only in the scheduled job, never in
the scan's redirect. `LINK_MONITOR_ALLOW_LOOPBACK=1` (local development only, refused on any deployment) lets a check
reach 127.0.0.1 test servers; `EMAIL_SINK_DIR` writes alert emails to a folder instead of sending them.

## Production steps

1. Apply migration `0023_link_monitor` (`pnpm db:migrate`).
2. Set `CRON_SECRET` in the Vercel project (Production), on the Pro plan for the 5-minute schedule; deploy so
   `vercel.json` registers the cron job.
3. Smoke test with a test account and test recipient: a Dynamic code on a plan pointing at a page you control; make it
   answer 404 for two runs (one email), then 200 (one recovery email); check Vercel's cron logs for 200 responses.

Later scope (not built): fallback destinations, faster checks or longer history on Studio, Henny artwork in the emails,
"Check again now".
