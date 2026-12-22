-- The schema from docs/ARCHITECTURE.md, Appendix A. Change the schema with a new numbered file, never by editing this one.

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  name          text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  password_hash text NOT NULL,
  role          text NOT NULL DEFAULT 'fan' CHECK (role IN ('fan','admin')),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

CREATE TABLE matches (
  id        text PRIMARY KEY,
  home      text NOT NULL,
  away      text NOT NULL,
  status    text NOT NULL CHECK (status IN ('live','completed')),
  round     int      NOT NULL DEFAULT 1,
  innings   smallint NOT NULL DEFAULT 1 CHECK (innings IN (1,2)),
  over_no   smallint NOT NULL DEFAULT -1 CHECK (over_no BETWEEN -1 AND 19),
  last_seq  bigint   NOT NULL DEFAULT 0
);

CREATE TABLE rounds (
  match_id   text NOT NULL REFERENCES matches(id),
  round      int  NOT NULL,
  result     text,
  scorecard  jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at   timestamptz,
  PRIMARY KEY (match_id, round)
);

CREATE TABLE balls (
  match_id    text     NOT NULL REFERENCES matches(id),
  seq         bigint   NOT NULL,
  round       int      NOT NULL,
  innings     smallint NOT NULL,
  over_no     smallint NOT NULL CHECK (over_no BETWEEN 0 AND 19),
  delivery    smallint NOT NULL,
  legal       boolean  NOT NULL,
  batter      text NOT NULL,
  non_striker text NOT NULL,
  bowler      text NOT NULL,
  runs_bat    smallint NOT NULL CHECK (runs_bat BETWEEN 0 AND 6),
  runs_extra  smallint NOT NULL CHECK (runs_extra BETWEEN 0 AND 7),
  extra_type  text CHECK (extra_type IN ('wide','no_ball','bye','leg_bye')),
  bye_type    text CHECK (bye_type IN ('bye','leg_bye')),
  wicket_kind text CHECK (wicket_kind IN ('bowled','caught','lbw','run_out','stumped')),
  player_out  text,
  fielder     text,
  shot        text,
  zone        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, seq),
  UNIQUE (match_id, round, innings, over_no, delivery),
  CHECK (legal = (extra_type IS NULL OR extra_type IN ('bye','leg_bye'))),
  -- bye_type marks byes or leg byes run off a no-ball, so nothing was hit.
  -- IS NOT NULL is needed: NULL = 'no_ball' is NULL, and a CHECK lets NULL pass.
  CHECK (bye_type IS NULL OR (extra_type IS NOT NULL AND extra_type = 'no_ball' AND runs_bat = 0)),
  -- only a hit scores bat runs; a wide or no-ball always gives at least 1 extra
  CHECK (extra_type IS NULL OR extra_type = 'no_ball' OR runs_bat = 0),
  CHECK (extra_type IS NOT NULL OR runs_extra = 0),
  CHECK (extra_type IS NULL OR runs_extra >= 1),
  CHECK (bye_type IS NULL OR runs_extra >= 2),
  -- once runs are run, only a run out can end the ball; a stumping off a wide keeps its 1 penalty run.
  -- A free hit depends on the ball before, so the engine checks that, not a row check.
  CHECK (wicket_kind IS NULL OR wicket_kind = 'run_out'
         OR (extra_type IS NULL AND runs_bat = 0)
         OR (wicket_kind = 'stumped' AND extra_type = 'wide' AND runs_extra = 1)),
  -- a no-ball without byes has exactly its 1 penalty run as extras
  CHECK (extra_type IS DISTINCT FROM 'no_ball' OR bye_type IS NOT NULL OR runs_extra = 1),
  CHECK ((wicket_kind IS NULL) = (player_out IS NULL))
);

CREATE TABLE commentary (
  match_id text   NOT NULL,
  seq      bigint NOT NULL,
  text     text   NOT NULL,
  source   text   NOT NULL CHECK (source IN ('live','bank','template')),
  PRIMARY KEY (match_id, seq),
  FOREIGN KEY (match_id, seq) REFERENCES balls ON DELETE CASCADE
);

CREATE TABLE predictions (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    uuid     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id   text     NOT NULL REFERENCES matches(id),
  round      int      NOT NULL,
  innings    smallint NOT NULL,
  over_no    smallint NOT NULL,
  bucket     text     NOT NULL CHECK (bucket IN ('0-5','6-10','11+')),
  status     text     NOT NULL DEFAULT 'open' CHECK (status IN ('open','scored','void')),
  points     smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, match_id, round, innings, over_no)
);
CREATE INDEX predictions_over ON predictions (match_id, round, innings, over_no);

CREATE TABLE chat_messages (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  match_id   text NOT NULL REFERENCES matches(id),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text       text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 280),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_recent ON chat_messages (match_id, id DESC);

CREATE TABLE innings_summaries (
  match_id   text NOT NULL,
  round      int  NOT NULL,
  innings    smallint NOT NULL,
  summary    text NOT NULL,
  highlights text[] NOT NULL CHECK (cardinality(highlights) = 3),
  source     text NOT NULL CHECK (source IN ('live','template')),
  PRIMARY KEY (match_id, round, innings),
  FOREIGN KEY (match_id, round) REFERENCES rounds ON DELETE CASCADE
);

CREATE TABLE ai_usage (
  day     date NOT NULL,
  purpose text NOT NULL,
  calls   int  NOT NULL DEFAULT 0,
  PRIMARY KEY (day, purpose)
);
