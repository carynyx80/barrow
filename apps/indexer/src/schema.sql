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

CREATE TABLE IF NOT EXISTS calls (
  id                  text PRIMARY KEY,
  caller_account      text NOT NULL,
  gang_id             text NOT NULL,
  venue               smallint NOT NULL,
  market              text NOT NULL,
  side                smallint NOT NULL,
  size_usd            numeric(78,0) NOT NULL,
  fill                numeric(78,0) NOT NULL,
  index_at_post       numeric(78,0) NOT NULL,
  leverage            smallint NOT NULL,
  posted_at           bigint NOT NULL,
  window_ends         bigint NOT NULL,
  copies              integer NOT NULL DEFAULT 0,
  fades               integer NOT NULL DEFAULT 0,
  caller_exited_early boolean NOT NULL DEFAULT false,
  flagged             boolean NOT NULL DEFAULT false,
  tx                  text
);
CREATE INDEX IF NOT EXISTS calls_gang_posted ON calls (gang_id, posted_at DESC);

CREATE TABLE IF NOT EXISTS copies (
  tx             text NOT NULL,
  log_index      integer NOT NULL,
  call_id        text NOT NULL,
  copier_account text NOT NULL,
  kind           text NOT NULL,
  size_usd       numeric(78,0) NOT NULL,
  fill           numeric(78,0),
  fee            numeric(78,0),
  PRIMARY KEY (tx, log_index)
);
CREATE INDEX IF NOT EXISTS copies_call ON copies (call_id);

CREATE TABLE IF NOT EXISTS positions (
  id         numeric(78,0) PRIMARY KEY,
  account    text NOT NULL,
  market     text NOT NULL,
  side       text NOT NULL,
  size       numeric(78,0) NOT NULL,
  entry      numeric(78,0) NOT NULL,
  margin     numeric(78,0) NOT NULL,
  collateral text NOT NULL DEFAULT 'USDG',
  f_entry    numeric(78,0),
  opened_at  bigint NOT NULL,
  call_id    text,
  status     text NOT NULL DEFAULT 'OPEN',
  closed_at  bigint,
  pnl        numeric(78,0)
);
CREATE INDEX IF NOT EXISTS positions_account ON positions (account, status);
CREATE INDEX IF NOT EXISTS positions_open_market ON positions (market) WHERE status = 'OPEN';

CREATE TABLE IF NOT EXISTS funding_snapshots (
  market        text NOT NULL,
  block         bigint NOT NULL,
  tx            text NOT NULL,
  log_index     integer NOT NULL,
  rate_per_sec  numeric(78,0) NOT NULL,
  cum_funding   numeric(78,0) NOT NULL,
  at            bigint NOT NULL,
  PRIMARY KEY (tx, log_index)
);
CREATE INDEX IF NOT EXISTS funding_market_time ON funding_snapshots (market, at);

CREATE TABLE IF NOT EXISTS fee_events (
  tx        text NOT NULL,
  log_index integer NOT NULL,
  bucket    text NOT NULL,
  route     text NOT NULL,
  token     text NOT NULL,
  amount    numeric(78,0) NOT NULL,
  call_id   text,
  at        bigint NOT NULL,
  PRIMARY KEY (tx, log_index)
);
