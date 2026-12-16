-- Colaborări, a doua versiune (16 dec 2026, după revizuirea din canvasul „Colaborări — propuneri”).

-- „Văzut de N colegi”: cine a văzut anunțul în listă (un rând pe persoană și anunț; autorul nu se numără).
CREATE TABLE IF NOT EXISTS collab_views (
  post_id         TEXT NOT NULL REFERENCES collab_posts(id),
  user_id         TEXT NOT NULL REFERENCES users(id),
  test            INTEGER NOT NULL DEFAULT 0,
  at              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (post_id, user_id)
);

-- Sfârșitul lucrării: autorul o marchează „Finalizată” (collab_posts.status = 'finalizat', finished_at) și spune cum a mers.
-- rating: good = „Excelent, aș lucra din nou” (o recomandare), ok = „Bine”, bad = „Au fost probleme” (ajunge doar la echipa UVALO,
-- nu apare nicăieri public). Pe profilul colegului: „N lucrări finalizate · M recomandări” + frazele de la good / ok.
ALTER TABLE collab_posts ADD COLUMN finished_at TEXT;
CREATE TABLE IF NOT EXISTS collab_reviews (
  post_id         TEXT PRIMARY KEY REFERENCES collab_posts(id),
  by_id           TEXT NOT NULL REFERENCES users(id),   -- autorul anunțului
  user_id         TEXT NOT NULL REFERENCES users(id),   -- colegul care a făcut lucrarea
  rating          TEXT NOT NULL,                        -- good | ok | bad
  note            TEXT,
  test            INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_collab_reviews_user ON collab_reviews(user_id);

-- Expirarea: la 7 zile după termen (fără termen: la 30 de zile de la publicare) autorul e întrebat dacă lucrarea s-a rezolvat
-- (expire_asked_at); fără răspuns în alte 7 zile anunțul se arhivează singur (auto_archived_at). „Prelungește” le golește.
ALTER TABLE collab_posts ADD COLUMN expire_asked_at TEXT;
ALTER TABLE collab_posts ADD COLUMN auto_archived_at TEXT;

-- Cererile: stări noi respins („Nu de data asta”) și inchis (autorul a ales pe altcineva), cu data deciziei.
ALTER TABLE collab_requests ADD COLUMN decided_at TEXT;

-- Mesajele speciale din chat: kind = slot (o oră propusă, meta {date, time, note, state}), file (CF / plan; fișierul în R2 `FILES`,
-- cheia collab/<conversație>/<id>.<ext>, meta {name, size, type, key, doc, insp_file}), addr (adresa, meta {text, lat, lng}). NULL = text.
ALTER TABLE collab_messages ADD COLUMN kind TEXT;
ALTER TABLE collab_messages ADD COLUMN meta TEXT;

-- Notificări pe telefon (push, prin abonările aplicației de inspecții) pentru anunț nou în zonă, cerere la anunțul meu, mesaj nou.
ALTER TABLE collab_profiles ADD COLUMN push_notif INTEGER NOT NULL DEFAULT 1;
