-- Run this once in Cloudflare: Storage & databases > D1 > your database > Console.
CREATE TABLE IF NOT EXISTS testimonials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT '',
  company TEXT NOT NULL DEFAULT '',
  relationship TEXT NOT NULL DEFAULT '',
  quote TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  email_verified INTEGER NOT NULL DEFAULT 0,
  linkedin TEXT NOT NULL DEFAULT '',
  consent_publish INTEGER NOT NULL DEFAULT 0,
  consent_linkedin INTEGER NOT NULL DEFAULT 0,
  consent_own_words INTEGER NOT NULL DEFAULT 0,
  share INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  date_label TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  approved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_testimonials_status ON testimonials (status, display_order, id);

CREATE TABLE IF NOT EXISTS rate_events (
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate_events ON rate_events (kind, key, ts);

-- Your existing public LinkedIn recommendation (from Michael Peil), approved and visible.
INSERT INTO testimonials (name, role, company, relationship, quote, source, source_url, date_label, status, approved_at)
SELECT 'Michael Peil', 'Executive Director', 'International Law Students Association', 'Managed Chimi directly',
  'Chimi helped to roll out the first IT system at Bhutan’s first law school. She consistently delivered in a very challenging and changing environment.',
  'Recommendation on LinkedIn', 'https://www.linkedin.com/in/chimi-wangmo-52238b100/details/recommendations/', 'April 2025', 'approved', datetime('now')
WHERE NOT EXISTS (SELECT 1 FROM testimonials WHERE name = 'Michael Peil');
