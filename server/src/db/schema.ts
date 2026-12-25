import { getErrorCode, getSafeErrorMessage } from "../http/errors.js";
import { pool } from "./pool.js";

const statements = [
  `CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('fan', 'admin', 'moderator')),
    muted_until TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE users
    ADD COLUMN IF NOT EXISTS muted_until TIMESTAMPTZ`,
  `ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check`,
  `ALTER TABLE users
    ADD CONSTRAINT users_role_check CHECK (role IN ('fan', 'admin', 'moderator'))`,
  `CREATE INDEX IF NOT EXISTS users_role_idx ON users (role)`,
  `CREATE TABLE IF NOT EXISTS matches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    title TEXT NOT NULL,
    team_a TEXT NOT NULL,
    team_b TEXT NOT NULL,
    venue TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'scheduled'
      CHECK (status IN ('scheduled', 'live', 'completed', 'abandoned')),
    current_innings INTEGER NOT NULL DEFAULT 1 CHECK (current_innings >= 1),
    overs_limit SMALLINT NOT NULL DEFAULT 20 CHECK (overs_limit >= 1),
    score JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(score) = 'object'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS matches_status_created_at_idx
    ON matches (status, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS chat_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    match_id UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL CHECK (
      char_length(regexp_replace(body, '^[[:space:]]+|[[:space:]]+$', '', 'g'))
        BETWEEN 1 AND 300
    ),
    is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
    deleted_by UUID REFERENCES users(id) ON DELETE SET NULL,
    deleted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS chat_messages_match_created_at_idx
    ON chat_messages (match_id, created_at DESC)`,
  `ALTER TABLE matches
    ADD COLUMN IF NOT EXISTS current_innings INTEGER NOT NULL DEFAULT 1
      CHECK (current_innings >= 1)`,
  `ALTER TABLE matches
    ADD COLUMN IF NOT EXISTS overs_limit SMALLINT NOT NULL DEFAULT 20
      CHECK (overs_limit >= 1)`,
  `CREATE TABLE IF NOT EXISTS deliveries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    seq INTEGER GENERATED ALWAYS AS IDENTITY,
    match_id UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    innings INTEGER NOT NULL DEFAULT 1 CHECK (innings >= 1),
    over_number SMALLINT NOT NULL CHECK (over_number >= 1),
    ball_in_over SMALLINT NOT NULL CHECK (ball_in_over >= 1),
    runs_off_bat SMALLINT NOT NULL DEFAULT 0 CHECK (runs_off_bat >= 0),
    extras SMALLINT NOT NULL DEFAULT 0 CHECK (extras >= 0),
    is_legal BOOLEAN NOT NULL DEFAULT TRUE,
    wicket_type TEXT CHECK (wicket_type IS NULL OR char_length(btrim(wicket_type)) > 0),
    dismissed_player TEXT,
    striker TEXT,
    non_striker TEXT,
    bowler TEXT,
    commentary TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE deliveries
    ADD COLUMN IF NOT EXISTS seq INTEGER GENERATED ALWAYS AS IDENTITY`,
  `ALTER TABLE deliveries
    ADD COLUMN IF NOT EXISTS is_legal BOOLEAN NOT NULL DEFAULT TRUE`,
  `ALTER TABLE deliveries
    ADD COLUMN IF NOT EXISTS innings INTEGER NOT NULL DEFAULT 1
      CHECK (innings >= 1)`,
  `ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS striker TEXT`,
  `ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS non_striker TEXT`,
  `ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS bowler TEXT`,
  `ALTER TABLE deliveries
    DROP CONSTRAINT IF EXISTS deliveries_match_id_over_number_ball_in_over_key`,
  `CREATE UNIQUE INDEX IF NOT EXISTS deliveries_seq_unique_idx ON deliveries (seq)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS deliveries_match_seq_unique_idx
    ON deliveries (match_id, seq)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS deliveries_match_innings_position_unique_idx
    ON deliveries (match_id, innings, over_number, ball_in_over)`,
  `CREATE INDEX IF NOT EXISTS deliveries_match_innings_seq_idx
    ON deliveries (match_id, innings, seq)`,
  `CREATE INDEX IF NOT EXISTS deliveries_match_position_idx
    ON deliveries (match_id, over_number, ball_in_over)`,
  `CREATE TABLE IF NOT EXISTS predictions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    match_id UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    innings INTEGER NOT NULL CHECK (innings >= 1),
    over INTEGER NOT NULL CHECK (over >= 1),
    bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
    points_awarded INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE predictions
    ADD COLUMN IF NOT EXISTS points_awarded INTEGER`,
  `CREATE UNIQUE INDEX IF NOT EXISTS predictions_match_user_innings_over_unique_idx
    ON predictions (match_id, user_id, innings, over)`,
  `CREATE INDEX IF NOT EXISTS predictions_match_innings_over_idx
    ON predictions (match_id, innings, over)`,
];

async function main(): Promise<void> {
  for (const statement of statements) {
    await pool.query(statement);
  }

  console.log("Database schema is ready.");
}

main()
  .catch((error: unknown) => {
    console.error("Database schema setup failed.", {
      code: getErrorCode(error) ?? "unknown",
      message: getSafeErrorMessage(error),
    });
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
