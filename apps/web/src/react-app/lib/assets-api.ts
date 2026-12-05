export type AssetSource = "upload" | "url" | "harvest";

export type AssetRecord = {
  id: string;
  title: string;
  source: AssetSource;
  sourceUrl: string | null;
  r2Key: string;
  contentType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  tags: string[];
  createdAt: string;
  parentAssetId: string | null;
  accepted: boolean;
  contentUrl: string;
};

export type AssetListResult = {
  status: string;
  storage: "r2+d1" | "memory";
  reason?: string;
  query: string | null;
  assets: AssetRecord[];
};

export type AssetIngestResult = {
  status: string;
  storage: "r2+d1" | "memory";
  reason?: string;
  asset: AssetRecord;
};

export type HarvestBox = {
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  score: number;
};

export type HarvestPiece = {
  asset: AssetRecord;
  label: string;
  score: number;
  box: HarvestBox;
  cropMethod: string;
};

export type HarvestResult = {
  status: string;
  source: string;
  model: string;
  gatewayId: string;
  logId: string | null;
  reason?: string;
  storage: "r2+d1" | "memory";
  storageReason?: string;
  parent: AssetRecord;
  pieces: HarvestPiece[];
  accepted: boolean;
};

export async function listAssets(
  query?: string,
  options?: { includePending?: boolean; parent?: string },
): Promise<AssetListResult> {
  const params = new URLSearchParams();
  if (query?.trim()) params.set("q", query.trim());
  if (options?.includePending) params.set("includePending", "1");
  if (options?.parent) params.set("parent", options.parent);
  const suffix = params.size ? `?${params}` : "";
  const response = await fetch(`/api/assets${suffix}`);
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(detail || `List assets failed (${response.status})`);
  }
  return (await response.json()) as AssetListResult;
}

export async function ingestFromUrl(input: {
  url: string;
  title?: string;
  tags?: string[];
}): Promise<AssetIngestResult> {
  const response = await fetch("/api/assets/ingest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url: input.url,
      title: input.title,
      tags: input.tags,
    }),
  });
  return parseIngest(response);
}

export async function ingestFromFile(input: {
  file: File;
  title?: string;
  tags?: string;
}): Promise<AssetIngestResult> {
  const form = new FormData();
  form.set("file", input.file);
  if (input.title?.trim()) form.set("title", input.title.trim());
  if (input.tags?.trim()) form.set("tags", input.tags.trim());
  const response = await fetch("/api/assets/ingest", {
    method: "POST",
    body: form,
  });
  return parseIngest(response);
}

export async function harvestAsset(input: {
  assetId: string;
  autoAccept?: boolean;
}): Promise<HarvestResult> {
  const response = await fetch("/api/assets/harvest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      assetId: input.assetId,
      autoAccept: input.autoAccept ?? false,
    }),
  });
  const payload = (await response.json().catch(() => ({}))) as HarvestResult & {
    error?: string;
  };
  if (!response.ok) {
    throw new Error(payload.error || `Harvest failed (${response.status})`);
  }
  return payload;
}

export async function acceptHarvestPieces(pieceIds: string[]): Promise<{
  status: string;
  storage: string;
  accepted: AssetRecord[];
}> {
  const response = await fetch("/api/assets/harvest/accept", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pieceIds }),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    status: string;
    storage: string;
    accepted: AssetRecord[];
    error?: string;
  };
  if (!response.ok) {
    throw new Error(payload.error || `Accept failed (${response.status})`);
  }
  return payload;
}

export async function discardHarvestPieces(pieceIds: string[]): Promise<{
  status: string;
  discarded: string[];
}> {
  const response = await fetch("/api/assets/harvest/discard", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pieceIds }),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    status: string;
    discarded: string[];
    error?: string;
  };
  if (!response.ok) {
    throw new Error(payload.error || `Discard failed (${response.status})`);
  }
  return payload;
}

async function parseIngest(response: Response): Promise<AssetIngestResult> {
  const payload = (await response.json().catch(() => ({}))) as AssetIngestResult & {
    error?: string;
  };
  if (!response.ok) {
    throw new Error(payload.error || `Ingest failed (${response.status})`);
  }
  return payload;
}
