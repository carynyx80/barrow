-- Automatic payouts from a server-held payout wallet. Idempotent; runs on every boot.
-- status: queued | sending | paid | rejected. 'sending' = signed tx stored (tx_hash + signed_tx) before broadcast,
-- so a crash can only ever re-send the same transaction (same nonce), never a second payment.
ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS signed_tx text;
ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS auto boolean NOT NULL DEFAULT false;
ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS auto_note text;
ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS sent_at timestamptz;
CREATE INDEX IF NOT EXISTS withdrawals_sending ON withdrawals (id) WHERE status = 'sending';
ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS auto_blocked boolean NOT NULL DEFAULT false;
-- Small key/value facts the API publishes for the ops services (e.g. the payout wallet address; never key material).
CREATE TABLE IF NOT EXISTS app_meta (key text PRIMARY KEY, value text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
