-- Photo library: source photos (people, objects, backgrounds) used to build
-- thumbnails. Separate from the reference library in `thumbnails`.
CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  sha256 TEXT NOT NULL UNIQUE,
  original_key TEXT NOT NULL,
  preview_key TEXT,
  cutout_key TEXT,                          -- background-removed PNG (same pixel size as original)
  cutout_box TEXT,                          -- JSON PhotoBox of the opaque area
  cutout_at TEXT,                           -- cache-busting version for the cutout URL
  filename TEXT NOT NULL DEFAULT '',
  content_type TEXT NOT NULL DEFAULT 'image/jpeg',
  width INTEGER,
  height INTEGER,
  bytes INTEGER NOT NULL DEFAULT 0,
  -- Provenance. source: upload | web
  source TEXT NOT NULL DEFAULT 'upload',
  source_url TEXT,
  source_page TEXT,
  license TEXT,
  attribution TEXT,
  title TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  favorite INTEGER NOT NULL DEFAULT 0,
  -- AI analysis. status: pending | analyzing | ready | failed
  status TEXT NOT NULL DEFAULT 'pending',
  error TEXT,
  description TEXT NOT NULL DEFAULT '',
  expression TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',          -- JSON string[] (AI tags + manual tags)
  ai_tags TEXT NOT NULL DEFAULT '[]',       -- JSON string[] from the last analysis (to keep manual tags on re-analyze)
  colors TEXT NOT NULL DEFAULT '[]',        -- JSON hex string[]
  subjects TEXT NOT NULL DEFAULT '[]',      -- JSON PhotoBox[] (faces, people)
  model TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  analyzed_at TEXT
);

CREATE INDEX photos_created_at ON photos (created_at DESC);
CREATE INDEX photos_status ON photos (status);

CREATE VIRTUAL TABLE photos_fts USING fts5 (
  title, description, tags, expression, notes, attribution, filename,
  content = 'photos', content_rowid = 'rowid',
  tokenize = 'porter unicode61'
);

CREATE TRIGGER photos_ai AFTER INSERT ON photos BEGIN
  INSERT INTO photos_fts (rowid, title, description, tags, expression, notes, attribution, filename)
  VALUES (new.rowid, new.title, new.description, new.tags, new.expression, new.notes, coalesce(new.attribution, ''), new.filename);
END;

CREATE TRIGGER photos_ad AFTER DELETE ON photos BEGIN
  INSERT INTO photos_fts (photos_fts, rowid, title, description, tags, expression, notes, attribution, filename)
  VALUES ('delete', old.rowid, old.title, old.description, old.tags, old.expression, old.notes, coalesce(old.attribution, ''), old.filename);
END;

CREATE TRIGGER photos_au AFTER UPDATE ON photos BEGIN
  INSERT INTO photos_fts (photos_fts, rowid, title, description, tags, expression, notes, attribution, filename)
  VALUES ('delete', old.rowid, old.title, old.description, old.tags, old.expression, old.notes, coalesce(old.attribution, ''), old.filename);
  INSERT INTO photos_fts (rowid, title, description, tags, expression, notes, attribution, filename)
  VALUES (new.rowid, new.title, new.description, new.tags, new.expression, new.notes, coalesce(new.attribution, ''), new.filename);
END;
