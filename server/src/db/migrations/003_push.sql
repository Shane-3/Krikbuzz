-- Phones that asked to hear of each wicket (B3). For one match only: rows of an earlier round are deleted.
-- An endpoint is a secret of its fan, because whoever has it can send to the phone. No name or account is kept with it.
CREATE TABLE push_subscriptions (
  endpoint   text PRIMARY KEY CHECK (char_length(endpoint) <= 1000),
  match_id   text NOT NULL REFERENCES matches(id),
  round      int  NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_subscriptions_round ON push_subscriptions (match_id, round);
