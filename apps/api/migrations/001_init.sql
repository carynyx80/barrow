-- Squawk api schema (idempotent; runs on every boot).
CREATE TABLE IF NOT EXISTS oracle_rounds (
  feed        text        NOT NULL,
  round_id    numeric(30,0) NOT NULL,
  answer      numeric(78,0) NOT NULL,
  updated_at  bigint      NOT NULL,
  inserted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (feed, round_id)
);
CREATE INDEX IF NOT EXISTS oracle_rounds_feed_time ON oracle_rounds (feed, updated_at);

CREATE TABLE IF NOT EXISTS users (
  address    text PRIMARY KEY,
  handle     text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS auth_nonces (
  nonce      text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at    timestamptz
);

CREATE TABLE IF NOT EXISTS gangs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  slug        text NOT NULL UNIQUE,
  owner       text,
  visibility  text NOT NULL DEFAULT 'PUBLIC',
  system      boolean NOT NULL DEFAULT false,
  member_cap  integer NOT NULL DEFAULT 50,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gang_members (
  gang_id     uuid NOT NULL REFERENCES gangs(id) ON DELETE CASCADE,
  address     text NOT NULL,
  role        text NOT NULL DEFAULT 'MEMBER',
  muted_until timestamptz,
  joined_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (gang_id, address)
);

CREATE TABLE IF NOT EXISTS messages (
  id         bigserial PRIMARY KEY,
  gang_id    uuid NOT NULL REFERENCES gangs(id) ON DELETE CASCADE,
  address    text,
  body       text NOT NULL,
  kind       text NOT NULL DEFAULT 'chat',
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_by text
);
CREATE INDEX IF NOT EXISTS messages_gang_id_desc ON messages (gang_id, id DESC);

CREATE TABLE IF NOT EXISTS ai_runs (
  id           bigserial PRIMARY KEY,
  market       text NOT NULL,
  inputs_hash  text NOT NULL,
  outputs_json jsonb NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
