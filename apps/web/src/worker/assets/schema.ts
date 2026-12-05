const CREATE_ASSETS = `
CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  source TEXT NOT NULL,
  source_url TEXT,
  r2_key TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  tags TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
`;

const INDEXES = [
  `CREATE INDEX IF NOT EXISTS idx_assets_created_at ON assets (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_assets_title ON assets (title)`,
  `CREATE INDEX IF NOT EXISTS idx_assets_tags ON assets (tags)`,
  `CREATE INDEX IF NOT EXISTS idx_assets_source ON assets (source)`,
];

/** Idempotent schema bootstrap for local/dev when migrations were not applied yet. */
export async function ensureAssetSchema(db: Env["DB"]): Promise<void> {
  await db.prepare(CREATE_ASSETS).run();
  for (const sql of INDEXES) {
    await db.prepare(sql).run();
  }
}
