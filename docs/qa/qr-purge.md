# Permanent QR cleanup

Delete stays a soft delete with an 8-second Undo; the server accepts Undo for 30 seconds (`RESTORE_WINDOW_MS`). After
that window plus a grace hour (`PURGE_GRACE_MS`), `GET /api/cron/qr-purge` (every 15 minutes, `vercel.json`) removes
the code for good. Logic: `src/server/qr/purge-qr.ts`.

## What it removes and keeps

- **Removed (schema cascades):** `qr_code` and `qr_layout`, plus everything else the code owns:
  - hosted versions, scan counters, destination history and API idempotency keys;
  - phone tests, link monitoring, its placements and placement files;
  - Sold out states and cached `export_file` rows.
- **Removed later (storage):** export objects only the purged code referenced go into `storage_deletion` in the same
  transaction. The job then removes them; a failure stays queued with its error and retries with backoff (1 minute,
  doubling, up to an hour).
- **Kept:**
  - users, sessions, subscriptions, purchases, refunds, credits and allowance use;
  - short-code reservations (append-only, the slug is never reissued);
  - uploaded files, which are user-owned and may be shared (the existing `pnpm assets:cleanup` removes them once
    nothing refers to them);
  - page reports and Café Kits (their code link becomes null).
- **Blocked:** a code that `purchase`, `allowance_use` or `credit_ledger` refers to is never removed, because those
  foreign keys would cascade or detach financial history. The same goes for a code another code's placements are made
  from. Blocked codes stay soft-deleted (hidden) and are listed by the dry run.

## Safety

- **Locking:** each batch (50 codes) locks the owners' account rows, then the code rows, in the same order as Undo. It
  then rechecks under the lock that each code is still deleted, past the window and unblocked, so a successful Undo
  always wins.
- **Reruns:** reruns and overlapping runs are harmless.

## One-time cleanup

```sh
pnpm qr:purge                       # dry run: target database, rows by table, eligible ids, blocked codes, old drafts
pnpm qr:purge --apply               # remove the eligible codes (production also needs CONFIRM_PRODUCTION_PURGE=1)
pnpm qr:purge --delete-drafts=a,b   # soft-delete drafts the dry run listed; the job removes them after the window
```

Only codes with `deleted_at` set and the window over are selected. Old drafts with `deleted_at = NULL` are listed
separately and are never selected by age or status alone.

## Rollout

1. Apply migration `0028_qr_purge` (one new table, `storage_deletion`).
2. Run the dry run against production and confirm its scope.
3. Deploy. The cron starts purging eligible codes on its own schedule, so the deploy is itself the go-ahead for
   ongoing cleanup.
