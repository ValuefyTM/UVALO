-- Inspecții → colegi asociați: two valuers with their own UVALO accounts, linked so that each can give the other inspections
-- ("Cine o face" → un coleg asociat). The pair is stored once (a_id < b_id), whoever invited (by_id). Each side chooses whether
-- the colleague's inspections reach them directly (a_auto / b_auto = 1) or as a request to accept on the phone (default).
-- status: invited | active | declined | cancelled | ended. The history stays.
CREATE TABLE IF NOT EXISTS peer_links (
  id              TEXT PRIMARY KEY,
  a_id            TEXT NOT NULL REFERENCES users(id),
  b_id            TEXT NOT NULL REFERENCES users(id),
  by_id           TEXT NOT NULL REFERENCES users(id),   -- who invited
  status          TEXT NOT NULL,
  a_auto          INTEGER NOT NULL DEFAULT 0,           -- a receives b's inspections directly, without a request
  b_auto          INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  decided_at      TEXT,
  ended_by        TEXT REFERENCES users(id),
  ended_at        TEXT
);
CREATE INDEX IF NOT EXISTS idx_peer_links_a ON peer_links(a_id, status);
CREATE INDEX IF NOT EXISTS idx_peer_links_b ON peer_links(b_id, status);
-- at most one open (invited / active) link per pair
CREATE UNIQUE INDEX IF NOT EXISTS idx_peer_links_open ON peer_links(a_id, b_id) WHERE status IN ('invited', 'active');

-- Colaborări ↔ Inspecții: a post can stand for an inspection (published from the inspection form, or the inspection is created
-- when the author chooses a colleague for the post). The chosen colleague then receives that inspection on the phone.
ALTER TABLE collab_posts ADD COLUMN inspection_id TEXT REFERENCES inspections(id);
CREATE INDEX IF NOT EXISTS idx_collab_posts_insp ON collab_posts(inspection_id);
