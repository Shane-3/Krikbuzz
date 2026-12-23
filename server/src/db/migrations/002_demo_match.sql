-- The contract says GET /api/matches always includes id 'demo' (REQUIREMENTS.md section 1),
-- so the match and its first round are part of the schema, not something a process creates.
INSERT INTO matches (id, home, away, status) VALUES ('demo', 'Mariners', 'Falcons', 'live')
ON CONFLICT (id) DO NOTHING;

INSERT INTO rounds (match_id, round) VALUES ('demo', 1)
ON CONFLICT (match_id, round) DO NOTHING;
