import { Hono } from "hono";
import { memoryCount } from "../assets/memory-store";
import {
  IngestError,
  fetchRemoteImage,
  getAssetBytes,
  getAssetMeta,
  ingestAsset,
  listAssets,
  maxAssetBytes,
  parseIncomingTags,
} from "../assets/store";

/**
 * Asset library: ingest (URL / upload) → R2 originals + D1 metadata.
 * Falls back to in-memory storage when local R2/D1 bindings fail.
 * Harvest (AI crop) stays stubbed for a follow-up.
 */
export const assetRoutes = new Hono<{ Bindings: Env }>();

assetRoutes.get("/", async (c) => {
  const query = c.req.query("q") ?? c.req.query("query") ?? null;
  const listed = await listAssets(c.env, query);

  let objectCountHint: string | number = "unavailable";
  try {
    const listedR2 = await c.env.ASSETS.list({ limit: 1 });
    objectCountHint = listedR2.truncated ? "1+" : 0;
  } catch {
    objectCountHint = listed.storage === "memory" ? memoryCount() : "binding-error";
  }

  return c.json({
    status: listed.storage === "memory" ? "fallback" : "ok",
    storage: listed.storage,
    reason: listed.reason,
    query,
    storageMeta: {
      r2Binding: "ASSETS",
      d1Binding: "DB",
      objectCountHint,
      maxBytes: maxAssetBytes(),
    },
    endpoints: [
      "GET /api/assets",
      "GET /api/assets/:id",
      "GET /api/assets/:id/content",
      "POST /api/assets/ingest",
      "POST /api/assets/harvest",
    ],
    assets: listed.assets,
  });
});

assetRoutes.get("/:id/content", async (c) => {
  const id = c.req.param("id");
  const found = await getAssetBytes(c.env, id);
  if (!found) {
    return c.json({ status: "error", error: "Asset not found" }, 404);
  }
  return new Response(found.bytes, {
    status: 200,
    headers: {
      "Content-Type": found.contentType,
      "Cache-Control": "public, max-age=3600",
      "X-Asset-Storage": found.storage,
    },
  });
});

assetRoutes.get("/:id", async (c) => {
  const id = c.req.param("id");
  if (id === "ingest" || id === "harvest") {
    return c.notFound();
  }
  const found = await getAssetMeta(c.env, id);
  if (!found) {
    return c.json({ status: "error", error: "Asset not found" }, 404);
  }
  return c.json({
    status: found.storage === "memory" ? "fallback" : "ok",
    storage: found.storage,
    reason: found.reason,
    asset: found.record,
  });
});

assetRoutes.post("/ingest", async (c) => {
  try {
    const contentType = c.req.header("content-type") ?? "";

    if (contentType.includes("multipart/form-data")) {
      const form = await c.req.parseBody();
      const file = form.file ?? form.image ?? form.asset;
      if (!(file instanceof File)) {
        return c.json(
          { status: "error", error: "Expected multipart field `file` (image)" },
          400,
        );
      }
      const title =
        asString(form.title) || file.name.replace(/\.[^.]+$/, "") || "Upload";
      const tags = parseIncomingTags(form.tags);
      const bytes = await file.arrayBuffer();
      const stored = await ingestAsset(c.env, {
        bytes,
        contentType: file.type || "application/octet-stream",
        title,
        source: "upload",
        sourceUrl: null,
        tags,
      });
      return c.json(
        {
          status: stored.storage === "memory" ? "fallback" : "ok",
          storage: stored.storage,
          reason: stored.reason,
          asset: stored.record,
        },
        201,
      );
    }

    const body = (await c.req.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const url = asString(body.url) || asString(body.sourceUrl);
    if (!url) {
      return c.json(
        {
          status: "error",
          error:
            "Provide JSON `{ url, title?, tags? }` or multipart `file` upload",
        },
        400,
      );
    }

    const remote = await fetchRemoteImage(url);
    const title = asString(body.title) || undefined;
    const tags = parseIncomingTags(body.tags);
    const stored = await ingestAsset(c.env, {
      bytes: remote.bytes,
      contentType: remote.contentType,
      title: title ?? "",
      source: "url",
      sourceUrl: url,
      tags,
    });

    return c.json(
      {
        status: stored.storage === "memory" ? "fallback" : "ok",
        storage: stored.storage,
        reason: stored.reason,
        asset: stored.record,
      },
      201,
    );
  } catch (error) {
    if (error instanceof IngestError) {
      return c.json({ status: "error", error: error.message }, error.status);
    }
    return c.json(
      {
        status: "error",
        error: error instanceof Error ? error.message : String(error),
      },
      500,
    );
  }
});

assetRoutes.post("/harvest", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  return c.json(
    {
      status: "stub",
      note: "AI crop/harvest is a separate follow-up (TE-5). Use /ingest for library ingest.",
      accepted: false,
      echo: body,
      pieces: [],
    },
    501,
  );
});

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
