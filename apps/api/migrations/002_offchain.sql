-- Off-chain custodial engine (docs/api-contract-offchain.md). Idempotent; runs on every boot.
-- Money: integer micro-USDG (6 dec) in numeric(78,0). Prices/sizes: 1e18 fixed point in numeric(78,0). Never floats.

-- Legacy: the contract indexer once created tables named calls/positions with another shape (never populated: contracts
-- were not deployed). Move them aside so the engine tables below are created with the right columns.
DO $$
BEGIN
  IF to_regclass('public.positions') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'positions' AND column_name = 'reserved_profit') THEN
    ALTER TABLE positions RENAME TO legacy_indexer_positions;
    ALTER INDEX IF EXISTS positions_pkey RENAME TO legacy_indexer_positions_pkey;
    ALTER INDEX IF EXISTS positions_account RENAME TO legacy_indexer_positions_account;
    ALTER INDEX IF EXISTS positions_open_market RENAME TO legacy_indexer_positions_open_market;
  END IF;
  IF to_regclass('public.calls') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'calls' AND column_name = 'caller_position_id') THEN
    ALTER TABLE calls RENAME TO legacy_indexer_calls;
    ALTER INDEX IF EXISTS calls_pkey RENAME TO legacy_indexer_calls_pkey;
    ALTER INDEX IF EXISTS calls_gang_posted RENAME TO legacy_indexer_calls_gang_posted;
  END IF;
END $$;

-- Double-entry balances. account = lowercase user address, or a system account:
--   @house  (house P&L: fees, trader losses minus trader profits; may go negative)
--   @chain  (mirror of on-chain flows: deposits debit it, paid withdrawals credit it; negative = USDG owed to users on chain)
--   @escrow (caller copy-fee payouts held 24 h)
-- bucket: 'available' | 'held'
CREATE TABLE IF NOT EXISTS balances (
  account text NOT NULL,
  bucket  text NOT NULL,
  amount  numeric(78,0) NOT NULL DEFAULT 0,
  PRIMARY KEY (account, bucket)
);

CREATE TABLE IF NOT EXISTS ledger (
  id         bigserial PRIMARY KEY,
  tx_id      uuid NOT NULL,
  account    text NOT NULL,
  bucket     text NOT NULL,
  delta      numeric(78,0) NOT NULL,
  kind       text NOT NULL,
  ref        text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ledger_account ON ledger (account, id DESC);
CREATE INDEX IF NOT EXISTS ledger_tx ON ledger (tx_id);

-- Serialisation point for anything that changes house risk (opens, closes, liquidations, payouts).
CREATE TABLE IF NOT EXISTS house_lock (id int PRIMARY KEY);
INSERT INTO house_lock (id) VALUES (1) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS chain_cursors (
  name       text PRIMARY KEY,
  block      bigint NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS deposits (
  id           bigserial PRIMARY KEY,
  tx_hash      text NOT NULL,
  log_index    integer NOT NULL,
  block_number bigint NOT NULL,
  from_address text NOT NULL,
  amount       numeric(78,0) NOT NULL,
  status       text NOT NULL DEFAULT 'pending',
  created_at   timestamptz NOT NULL DEFAULT now(),
  credited_at  timestamptz,
  UNIQUE (tx_hash, log_index)
);
CREATE INDEX IF NOT EXISTS deposits_from ON deposits (from_address, id DESC);
CREATE INDEX IF NOT EXISTS deposits_pending ON deposits (status) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS withdrawals (
  id          bigserial PRIMARY KEY,
  owner       text NOT NULL,
  to_address  text NOT NULL,
  amount      numeric(78,0) NOT NULL,
  status      text NOT NULL DEFAULT 'queued',
  tx_hash     text UNIQUE,
  reason      text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  paid_at     timestamptz,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS withdrawals_owner ON withdrawals (owner, id DESC);
CREATE INDEX IF NOT EXISTS withdrawals_status ON withdrawals (status, id);

CREATE TABLE IF NOT EXISTS market_state (
  market_id         text PRIMARY KEY,
  funding_index     numeric(78,0) NOT NULL DEFAULT 0, -- cumulative USD (1e18) per 1 base unit, signed; longs pay when it rises
  funding_rate_bps_h numeric(20,6) NOT NULL DEFAULT 0, -- last applied rate, bps per hour (display only)
  funding_updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS api_keys (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner              text NOT NULL,
  label              text NOT NULL,
  key_hash           text NOT NULL UNIQUE,
  key_prefix         text NOT NULL,
  max_order_usd      numeric(78,0) NOT NULL,
  max_leverage       numeric(10,4) NOT NULL,
  max_daily_loss_usd numeric(78,0) NOT NULL,
  markets            text[],
  expires_at         timestamptz NOT NULL,
  revoked_at         timestamptz,
  last_used_at       timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS api_keys_owner ON api_keys (owner);

CREATE TABLE IF NOT EXISTS calls (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gang_id             uuid NOT NULL REFERENCES gangs(id) ON DELETE CASCADE,
  caller              text NOT NULL,
  market_id           text NOT NULL,
  side                text NOT NULL,
  leverage            numeric(10,4) NOT NULL,
  size_usd            numeric(78,0) NOT NULL, -- caller notional, micro-USD
  caller_fill         numeric(78,0) NOT NULL, -- 1e18
  index_at_post       numeric(78,0) NOT NULL, -- 1e18
  caller_position_id  bigint,
  posted_at           timestamptz NOT NULL DEFAULT now(),
  window_ends         timestamptz NOT NULL,
  copies              integer NOT NULL DEFAULT 0,
  fades               integer NOT NULL DEFAULT 0,
  caller_exited_early boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS calls_gang ON calls (gang_id, posted_at DESC);
CREATE INDEX IF NOT EXISTS calls_caller ON calls (caller, posted_at DESC);
CREATE INDEX IF NOT EXISTS calls_window ON calls (window_ends DESC);

CREATE TABLE IF NOT EXISTS positions (
  id               bigserial PRIMARY KEY,
  owner            text NOT NULL,
  market_id        text NOT NULL,
  side             text NOT NULL,             -- long | short
  spot             boolean NOT NULL DEFAULT false,
  kind             text NOT NULL DEFAULT 'own', -- own | copy | fade
  size             numeric(78,0) NOT NULL,    -- signed base 1e18 (+long, -short)
  entry            numeric(78,0) NOT NULL,    -- 1e18
  margin           numeric(78,0) NOT NULL,    -- micro-USDG
  leverage         numeric(10,4) NOT NULL,
  notional_open    numeric(78,0) NOT NULL,    -- micro-USD at open
  reserved_profit  numeric(78,0) NOT NULL,    -- micro-USDG
  funding_entry    numeric(78,0) NOT NULL,    -- signed, 1e18
  open_fee         numeric(78,0) NOT NULL DEFAULT 0,
  fees_paid        numeric(78,0) NOT NULL DEFAULT 0,
  realized_pnl     numeric(78,0),             -- signed micro-USDG: Σ payouts − margin consumed (net of close fees and funding)
  close_price      numeric(78,0),
  call_id          uuid,
  api_key_id       uuid,
  status           text NOT NULL DEFAULT 'open',
  opened_at        timestamptz NOT NULL DEFAULT now(),
  closed_at        timestamptz
);
CREATE INDEX IF NOT EXISTS positions_owner ON positions (owner, status, id DESC);
CREATE INDEX IF NOT EXISTS positions_open_market ON positions (market_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS positions_call ON positions (call_id) WHERE call_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS positions_key ON positions (api_key_id) WHERE api_key_id IS NOT NULL;

ALTER TABLE positions ADD COLUMN IF NOT EXISTS copy_fee numeric(78,0) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS caller_payouts (
  id          bigserial PRIMARY KEY,
  call_id     uuid NOT NULL,
  caller      text NOT NULL,
  position_id bigint NOT NULL,
  amount      numeric(78,0) NOT NULL,
  release_at  timestamptz NOT NULL,
  status      text NOT NULL DEFAULT 'escrowed', -- escrowed | released | forfeited
  created_at  timestamptz NOT NULL DEFAULT now(),
  settled_at  timestamptz
);
CREATE INDEX IF NOT EXISTS caller_payouts_due ON caller_payouts (release_at) WHERE status = 'escrowed';
CREATE INDEX IF NOT EXISTS caller_payouts_caller ON caller_payouts (caller, status);
