-- Reference library: every screenshot dumped into the app.
CREATE TABLE thumbnails (
  id TEXT PRIMARY KEY,
  sha256 TEXT NOT NULL UNIQUE,
  original_key TEXT NOT NULL,
  preview_key TEXT,
  filename TEXT NOT NULL DEFAULT '',
  content_type TEXT NOT NULL DEFAULT 'image/png',
  width INTEGER,
  height INTEGER,
  bytes INTEGER NOT NULL DEFAULT 0,
  -- Optional context supplied by the user.
  source_url TEXT,
  video_title TEXT,
  channel TEXT,
  notes TEXT NOT NULL DEFAULT '',
  favorite INTEGER NOT NULL DEFAULT 0,
  -- AI analysis. status: pending | analyzing | ready | failed
  status TEXT NOT NULL DEFAULT 'pending',
  error TEXT,
  description TEXT NOT NULL DEFAULT '',
  ocr_text TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',          -- JSON string[]
  colors TEXT NOT NULL DEFAULT '[]',        -- JSON hex string[]
  layout TEXT NOT NULL DEFAULT '',
  analysis TEXT,                            -- full JSON from the vision model
  model TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  analyzed_at TEXT
);

CREATE INDEX thumbnails_created_at ON thumbnails (created_at DESC);
CREATE INDEX thumbnails_status ON thumbnails (status);

CREATE VIRTUAL TABLE thumbnails_fts USING fts5 (
  description, ocr_text, tags, layout, filename, notes, video_title, channel,
  content = 'thumbnails', content_rowid = 'rowid',
  tokenize = 'porter unicode61'
);

CREATE TRIGGER thumbnails_ai AFTER INSERT ON thumbnails BEGIN
  INSERT INTO thumbnails_fts (rowid, description, ocr_text, tags, layout, filename, notes, video_title, channel)
  VALUES (new.rowid, new.description, new.ocr_text, new.tags, new.layout, new.filename, new.notes, coalesce(new.video_title, ''), coalesce(new.channel, ''));
END;

CREATE TRIGGER thumbnails_ad AFTER DELETE ON thumbnails BEGIN
  INSERT INTO thumbnails_fts (thumbnails_fts, rowid, description, ocr_text, tags, layout, filename, notes, video_title, channel)
  VALUES ('delete', old.rowid, old.description, old.ocr_text, old.tags, old.layout, old.filename, old.notes, coalesce(old.video_title, ''), coalesce(old.channel, ''));
END;

CREATE TRIGGER thumbnails_au AFTER UPDATE ON thumbnails BEGIN
  INSERT INTO thumbnails_fts (thumbnails_fts, rowid, description, ocr_text, tags, layout, filename, notes, video_title, channel)
  VALUES ('delete', old.rowid, old.description, old.ocr_text, old.tags, old.layout, old.filename, old.notes, coalesce(old.video_title, ''), coalesce(old.channel, ''));
  INSERT INTO thumbnails_fts (rowid, description, ocr_text, tags, layout, filename, notes, video_title, channel)
  VALUES (new.rowid, new.description, new.ocr_text, new.tags, new.layout, new.filename, new.notes, coalesce(new.video_title, ''), coalesce(new.channel, ''));
END;

-- Editor projects (thumbnails you are making).
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  document TEXT NOT NULL,                   -- JSON editor-core Document
  reference_ids TEXT NOT NULL DEFAULT '[]', -- JSON thumbnail ids used as inspiration
  preview_key TEXT,                         -- last exported PNG in R2
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX projects_updated_at ON projects (updated_at DESC);
