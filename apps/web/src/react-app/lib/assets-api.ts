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

export async function listAssets(query?: string): Promise<AssetListResult> {
  const params = new URLSearchParams();
  if (query?.trim()) params.set("q", query.trim());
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

async function parseIngest(response: Response): Promise<AssetIngestResult> {
  const payload = (await response.json().catch(() => ({}))) as AssetIngestResult & {
    error?: string;
  };
  if (!response.ok) {
    throw new Error(payload.error || `Ingest failed (${response.status})`);
  }
  return payload;
}
