-- Angajare (Colaborări → Angajare): job ads published by valuation offices (employment or long-term collaboration),
-- the valuers' applications, the conversation of each application, the team's notes and stars, views, saved ads,
-- the valuers' alerts and the CV kept in the account. Free for now: publishing goes through the gate in src/lib/jobs.ts
-- (app_settings "angajare" = {access: free | plan, max_active, daily_apps}), so the paid plan can limit it later.
-- Everything written while the module is not "Activ" (app_settings "angajare_mode") has test = 1 and can be deleted at once.

CREATE TABLE IF NOT EXISTS job_posts (
  id              TEXT PRIMARY KEY,
  org_id          TEXT NOT NULL REFERENCES orgs(id),
  created_by      TEXT NOT NULL REFERENCES users(id),
  title           TEXT NOT NULL DEFAULT '',
  role            TEXT NOT NULL DEFAULT 'evaluator',   -- evaluator | stagiar | inspector | asistent | verificator
  relation        TEXT NOT NULL DEFAULT 'full',        -- full | part | colab | lucrari
  seats           INTEGER NOT NULL DEFAULT 1,
  county          TEXT,
  city            TEXT,
  lat             REAL,
  lng             REAL,
  field_counties  TEXT NOT NULL DEFAULT '[]',          -- JSON: the counties of the field work
  schedule        TEXT NOT NULL DEFAULT '[]',          -- JSON: fix | flexibil | acasa
  specs_req       TEXT NOT NULL DEFAULT '[]',          -- JSON: ANEVAR specializations required (checked in the Tablou)
  specs_plus      TEXT NOT NULL DEFAULT '[]',          -- JSON: a plus, not required
  anevar_kind     TEXT NOT NULL DEFAULT 'titular',     -- titular | stagiar | oricare | fara (no ANEVAR card asked)
  years_min       INTEGER NOT NULL DEFAULT 0,          -- 0 | 2 | 5 | 10
  work_types      TEXT NOT NULL DEFAULT '[]',          -- JSON
  volume          TEXT,
  car             TEXT NOT NULL DEFAULT '[]',          -- JSON: permis | proprie | serviciu
  other_req       TEXT,
  pay_kind        TEXT NOT NULL DEFAULT 'lunar',       -- lunar | lucrare | mixt
  pay_min         INTEGER,
  pay_max         INTEGER,
  pay_net         INTEGER NOT NULL DEFAULT 1,
  pay_show        INTEGER NOT NULL DEFAULT 1,
  benefits        TEXT NOT NULL DEFAULT '[]',          -- JSON
  start_kind      TEXT NOT NULL DEFAULT 'asap',        -- asap | date
  start_on        TEXT,
  about           TEXT,                                -- about the firm, for this ad (from Firma mea by default)
  description     TEXT,
  questions       TEXT NOT NULL DEFAULT '[]',          -- JSON, at most 3: {id, text, type: yesno | short, expected?: da | nu}
  cv              TEXT NOT NULL DEFAULT 'optional',    -- cerut | optional | nu
  deadline        TEXT,                                -- YYYY-MM-DD
  receivers       TEXT NOT NULL DEFAULT '[]',          -- JSON: the firm's administrators notified of new applications
  digest          TEXT NOT NULL DEFAULT 'each',        -- each | daily
  confidential    INTEGER NOT NULL DEFAULT 0,          -- 1 = "Firmă de evaluare din <județ>" until the conversation opens
  status          TEXT NOT NULL DEFAULT 'ciorna',      -- ciorna | activ | pauza | ocupat | inchis
  close_reason    TEXT,                                -- ocupat | inchis | auto | admin
  published_at    TEXT,
  closed_at       TEXT,
  expire_asked_at TEXT,
  hidden_at       TEXT,                                -- hidden by the UVALO team (moderation)
  digest_at       TEXT,                                -- the last daily summary sent to the receivers
  test            INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_job_posts_status ON job_posts(status, published_at);
CREATE INDEX IF NOT EXISTS idx_job_posts_org ON job_posts(org_id, status);

CREATE TABLE IF NOT EXISTS job_applications (
  id              TEXT PRIMARY KEY,
  post_id         TEXT NOT NULL REFERENCES job_posts(id),
  user_id         TEXT NOT NULL REFERENCES users(id),
  message         TEXT,
  answers         TEXT NOT NULL DEFAULT '{}',          -- JSON {question id: answer}; "_car" = "Ai mașină proprie?"
  years           TEXT,                                -- what the candidate declared (prefilled from the Colaborări profile)
  driving         INTEGER,
  about           TEXT,
  cv_key          TEXT,                                -- R2 FILES: jobs/<post>/<application>.pdf
  cv_name         TEXT,
  cv_size         INTEGER,
  share_collab    INTEGER NOT NULL DEFAULT 0,          -- the Colaborări history goes to the firm only when ticked
  share_insp      INTEGER NOT NULL DEFAULT 0,          -- the number of inspections finished with the app in 12 months
  available       TEXT,                                -- imediat | 30 | alta
  available_note  TEXT,
  expect          TEXT,
  stage           TEXT NOT NULL DEFAULT 'nou',         -- nou | discutie | interviu | oferta | angajat | respins | inchis | retras
  seen_at         TEXT,
  seen_by         TEXT,
  opened_at       TEXT,                                -- the firm opened the conversation: the phone is shown from now on
  opened_by       TEXT,
  firm_read_at    TEXT,
  cand_read_at    TEXT,
  last_at         TEXT,
  interview_at    TEXT,                                -- Romania time, "YYYY-MM-DDTHH:MM"
  interview_place TEXT,
  reminded_at     TEXT,
  hire_kind       TEXT,                                -- membru | angajat | colaborator
  hire_state      TEXT,                                -- pending | accepted | declined
  hire_by         TEXT,
  hire_link       TEXT,                                -- office_links.id of the invitation (angajat / colaborator)
  reply_kind      TEXT,                                -- the reason chosen at rejection: altul | profil | ocupat
  decided_at      TEXT,
  test            INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
-- one open application per ad and person (a withdrawn one can be sent again)
CREATE UNIQUE INDEX IF NOT EXISTS idx_job_app_open ON job_applications(post_id, user_id) WHERE stage <> 'retras';
CREATE INDEX IF NOT EXISTS idx_job_app_post ON job_applications(post_id, stage);
CREATE INDEX IF NOT EXISTS idx_job_app_user ON job_applications(user_id, created_at);

CREATE TABLE IF NOT EXISTS job_messages (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  app_id          TEXT NOT NULL REFERENCES job_applications(id),
  user_id         TEXT REFERENCES users(id),           -- NULL = system message
  side            TEXT NOT NULL DEFAULT 'firm',        -- firm | cand | sys
  body            TEXT NOT NULL DEFAULT '',
  kind            TEXT,                                -- slot (interview) | reject | hire | NULL
  meta            TEXT,
  test            INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_job_msg_app ON job_messages(app_id, id);

-- the team's notes and stars: only the firm reads them
CREATE TABLE IF NOT EXISTS job_notes (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  app_id          TEXT NOT NULL REFERENCES job_applications(id),
  user_id         TEXT NOT NULL REFERENCES users(id),
  text            TEXT NOT NULL,
  test            INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_job_notes_app ON job_notes(app_id, id);
CREATE TABLE IF NOT EXISTS job_stars (
  app_id          TEXT NOT NULL REFERENCES job_applications(id),
  user_id         TEXT NOT NULL REFERENCES users(id),
  stars           INTEGER NOT NULL,
  test            INTEGER NOT NULL DEFAULT 0,
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (app_id, user_id)
);

-- "văzut de N evaluatori": one row per person
CREATE TABLE IF NOT EXISTS job_views (
  post_id         TEXT NOT NULL REFERENCES job_posts(id),
  user_id         TEXT NOT NULL REFERENCES users(id),
  test            INTEGER NOT NULL DEFAULT 0,
  at              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (post_id, user_id)
);
CREATE TABLE IF NOT EXISTS job_saved (
  user_id         TEXT NOT NULL REFERENCES users(id),
  post_id         TEXT NOT NULL REFERENCES job_posts(id),
  at              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (user_id, post_id)
);

-- the valuer's alerts, apart from the Colaborări zones
CREATE TABLE IF NOT EXISTS job_alerts (
  user_id         TEXT PRIMARY KEY REFERENCES users(id),
  counties        TEXT NOT NULL DEFAULT '[]',
  roles           TEXT NOT NULL DEFAULT '[]',
  relations       TEXT NOT NULL DEFAULT '[]',
  push            INTEGER NOT NULL DEFAULT 1,
  email           INTEGER NOT NULL DEFAULT 0,          -- a summary once a day
  mailed_at       TEXT,
  test            INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- the CV kept in the account (R2 FILES jobs/cv/<user>.pdf): each application gets its own copy
CREATE TABLE IF NOT EXISTS job_cv (
  user_id         TEXT PRIMARY KEY REFERENCES users(id),
  cv_key          TEXT NOT NULL,
  name            TEXT,
  size            INTEGER,
  uploaded_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- starts in Test: the UVALO administrators (and the test group) see it until it is switched to Activ
INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES ('angajare_mode', '{"mode":"test","users":[]}', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
