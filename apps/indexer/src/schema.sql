-- Squawk indexer tables (spec §16). Idempotent; shares DATABASE_URL with the api. Money as numeric(78,0) raw integers.
CREATE TABLE IF NOT EXISTS oracle_rounds (
  feed        text        NOT NULL,
  round_id    numeric(30,0) NOT NULL,
  answer      numeric(78,0) NOT NULL,
  updated_at  bigint      NOT NULL,
  inserted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (feed, round_id)
);
CREATE INDEX IF NOT EXISTS oracle_rounds_feed_time ON oracle_rounds (feed, updated_at);

CREATE TABLE IF NOT EXISTS idx_cursor (
  name        text PRIMARY KEY,
  block       bigint NOT NULL,
  block_hash  text,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS idx_events (
  tx_hash     text    NOT NULL,
  log_index   integer NOT NULL,
  block       bigint  NOT NULL,
  block_hash  text    NOT NULL,
  contract    text    NOT NULL,
  name        text    NOT NULL,
  args        jsonb   NOT NULL,
  at          bigint  NOT NULL,
  PRIMARY KEY (tx_hash, log_index)
);
CREATE INDEX IF NOT EXISTS idx_events_block ON idx_events (block);

-- Contract event tables (calls, copies, positions, funding_snapshots, fee_events) were removed: Squawk runs an
-- off-chain engine and the api owns tables named calls/positions with a different shape (apps/api/migrations/002_offchain.sql).
