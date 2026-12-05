-- Harvested pieces link back to their source asset and can await review.
ALTER TABLE assets ADD COLUMN parent_asset_id TEXT;
ALTER TABLE assets ADD COLUMN accepted INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_assets_parent_asset_id ON assets (parent_asset_id);
CREATE INDEX IF NOT EXISTS idx_assets_accepted ON assets (accepted);
