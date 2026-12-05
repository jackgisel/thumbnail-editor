export type AssetRecord = {
  id: string;
  title: string;
  source: "upload" | "url";
  sourceUrl: string | null;
  r2Key: string;
  contentType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  tags: string[];
  createdAt: string;
  /** Public Worker path to stream the original bytes. */
  contentUrl: string;
};

export type AssetListResponse = {
  status: "ok" | "fallback";
  storage: "r2+d1" | "memory";
  reason?: string;
  query: string | null;
  assets: AssetRecord[];
};

export type AssetIngestResponse = {
  status: "ok" | "fallback";
  storage: "r2+d1" | "memory";
  reason?: string;
  asset: AssetRecord;
};

export type AssetRow = {
  id: string;
  title: string;
  source: string;
  source_url: string | null;
  r2_key: string;
  content_type: string;
  byte_size: number;
  width: number | null;
  height: number | null;
  tags: string;
  created_at: string;
};
