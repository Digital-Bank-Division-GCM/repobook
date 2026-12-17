CREATE TABLE change_requests (
  id TEXT PRIMARY KEY,
  page TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  base_hash TEXT NOT NULL,
  base TEXT NOT NULL,
  edits TEXT NOT NULL DEFAULT '{}',
  change_count INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  status_by TEXT,
  status_at TEXT
);

CREATE INDEX idx_cr_page ON change_requests(page);
CREATE INDEX idx_cr_status ON change_requests(status, updated_at);

CREATE TABLE cr_comments (
  id TEXT PRIMARY KEY,
  cr_id TEXT NOT NULL REFERENCES change_requests(id),
  body TEXT NOT NULL,
  author TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_cr_comments_cr ON cr_comments(cr_id);
