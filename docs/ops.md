# Barrow operations: backups and health checks

The workspace is not on Railway Pro, so Railway's own volume backups and dashboard monitors are unavailable.
These two cron services in the `triumphant` project do the same job instead. Both build from `apps/ops`.

## `backup` (daily, 03:17 UTC)

`pg_dump --format=custom` of the Postgres database → `pg_restore --list` to prove the archive is readable →
upload to the Railway bucket `squawk-backups` under `postgres/squawk-<timestamp>.dump`.
Backups older than `BACKUP_RETAIN_DAYS` (14) are deleted, always keeping the newest `BACKUP_KEEP_MIN` (3).
A failed run exits 1 (shows as failed in Railway) and posts to `ALERT_WEBHOOK_URL` if set.

### Restore

1. Get the bucket credentials (Railway → `squawk-backups` → Credentials) and download the dump, e.g.
   `aws s3 cp s3://<bucket>/postgres/squawk-<timestamp>.dump . --endpoint-url <endpoint>`.
2. Stop writers first: set `ENGINE_DISABLED=1` on `api` (pauses trading and the deposit watcher), or scale `api` down.
3. Restore into a fresh database and check it before switching over:
   `createdb -h <host> -U postgres squawk_restore`
   `pg_restore --no-owner --dbname "postgresql://…/squawk_restore" squawk-<timestamp>.dump`
   `psql … -c "SELECT sum(delta) FROM ledger"` must be `0`.
4. Point `api` at the restored database (or `pg_restore --clean --if-exists` over the original) and re-enable it.
   The deposit watcher resumes from `chain_cursors`, so any deposits after the backup are re-scanned and credited once
   (`deposits` is unique on `tx_hash, log_index`). Withdrawals paid after the backup must be re-entered by hand from the
   company wallet's on-chain history: check the explorer before paying anything twice.

## `health` (every 5 minutes)

| Check | Fails when | Warns when |
|---|---|---|
| `http:<name>` | non-2xx/3xx or unreachable (each entry in `HEALTH_ENDPOINTS`) | slower than 5 s |
| `ledger` | ledger does not sum to 0, balances ≠ ledger, or a user balance is negative | |
| `solvency` | company wallet USDG < everything users are owed (balances + escrow) | |
| `gas` | | company wallet ETH < `HEALTH_MIN_GAS_ETH` (0.002) |
| `deposit-watcher` | cursor has not advanced for `HEALTH_DEPOSIT_MAX_STALE_MIN` (10) min | > 20 000 blocks behind head |
| `withdrawal-queue` | | a withdrawal has waited > 24 h |
| `stuck-deposits` | | a deposit is pending > 60 min |
| `escrow-release` | | a caller payout is > 1 h past release |
| `backup` | newest backup older than 26 h, or none | |

Any failure exits 1, so the run shows as failed in Railway's cron history. State is kept in the `ops_health_state` table;
`ALERT_WEBHOOK_URL` (a Discord or Slack incoming webhook) gets a message when a check changes state, again every hour while
it stays bad, and once when it recovers. Without a webhook the results are only in the service logs.

## House funding addresses

`HOUSE_FUNDING_ADDRESSES` on `api` (comma-separated) lists company-owned wallets. USDG they send to the company wallet
is booked to `@house` (house capital, ledger kind `house-funding`) instead of a user balance, and any Barrow balance
such an address already holds is moved to `@house` on the next deposit scan. Use one of these to add reserves.
Never list an address a customer controls.

## Automatic payouts

The API pays small withdrawals itself from a dedicated **payout wallet** (`apps/api/src/payouts.ts`). Everything else waits in `/admin` for the company wallet, as before.

| Rule (env on the `api` service) | Default |
| --- | --- |
| `PAYOUT_PRIVATE_KEY` — the payout wallet's key. Without it automatic payouts are off. | — |
| `AUTO_PAYOUT=0` — kill switch | on |
| `AUTO_PAYOUT_MAX_USDG` — largest withdrawal paid automatically | 250 |
| `AUTO_PAYOUT_DAILY_USDG` — total paid automatically per rolling 24 h | 2000 |
| `AUTO_PAYOUT_MIN_ACCOUNT_AGE_H` — the owner's first credited deposit must be this old | 24 |
| `AUTO_PAYOUT_MIN_GAS_ETH` — stop when the payout wallet has less ETH | 0.0002 |

How it stays safe:

- One payout at a time, under a Postgres advisory lock.
- The transfer is signed, and its hash and raw bytes are committed (`status = 'sending'`) before broadcast. After a crash only those bytes are re-broadcast, with the same nonce, so a withdrawal cannot be paid twice.
- It is marked paid only from a receipt carrying the exact USDG transfer. A reverted payout returns to the manual queue and is never retried automatically.
- Pressing **Pay** in `/admin` first puts the row on hold (`auto_blocked`), so the worker and the company wallet can never both pay it.
- Deny-listed owners are never paid automatically.

Funding: the payout wallet's address is in the API boot log ("automatic payouts on") and on `/admin`. Send it USDG and a little ETH from the company wallet. Its USDG counts toward house reserves and solvency. The health job reads its address from `app_meta`, warns on low gas (`payout-wallet`) and fails if a payout has been in flight for more than 15 minutes (`payouts-in-flight`).

Rotating the key: set `AUTO_PAYOUT=0`, wait until `/admin` shows 0 in flight, sweep the old wallet to the company wallet, replace `PAYOUT_PRIVATE_KEY`, then turn payouts back on.
