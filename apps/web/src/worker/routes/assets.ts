import { Hono } from "hono";
import { memoryCount } from "../assets/memory-store";
import { HarvestError, harvestAsset } from "../assets/harvest";
import {
  IngestError,
  acceptHarvestPieces,
  discardHarvestPieces,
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
 * AI harvest crops reusable pieces via AI Gateway vision, with local fallbacks.
 */
export const assetRoutes = new Hono<{ Bindings: Env }>();

assetRoutes.get("/", async (c) => {
  const query = c.req.query("q") ?? c.req.query("query") ?? null;
  const includePending = c.req.query("includePending") === "1";
  const parentAssetId = c.req.query("parent") ?? null;
  const listed = await listAssets(c.env, {
    query,
    includePending,
    parentAssetId,
  });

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
    includePending,
    parentAssetId,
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
      "POST /api/assets/harvest/accept",
      "POST /api/assets/harvest/discard",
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
  try {
    const body = (await c.req.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const assetId =
      asString(body.assetId) ||
      asString(body.id) ||
      asString(body.sourceAssetId);
    if (!assetId) {
      return c.json(
        {
          status: "error",
          error: "Provide JSON `{ assetId }` for a library source asset",
        },
        400,
      );
    }

    const autoAccept =
      body.autoAccept === true || body.autoAccept === "true" || body.autoAccept === 1;

    const result = await harvestAsset(c.env, assetId, { autoAccept });
    return c.json(
      {
        status: result.status,
        source: result.source,
        model: result.model,
        gatewayId: result.gatewayId,
        logId: result.logId,
        reason: result.reason,
        storage: result.storage,
        storageReason: result.storageReason,
        parent: result.parent,
        pieces: result.pieces,
        accepted: autoAccept,
      },
      201,
    );
  } catch (error) {
    if (error instanceof HarvestError) {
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

assetRoutes.post("/harvest/accept", async (c) => {
  try {
    const body = (await c.req.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const ids = parseIdList(body.pieceIds ?? body.ids ?? body.assetIds);
    if (ids.length === 0) {
      return c.json(
        { status: "error", error: "Provide `{ pieceIds: string[] }`" },
        400,
      );
    }
    const result = await acceptHarvestPieces(c.env, ids);
    return c.json({
      status: result.storage === "memory" ? "fallback" : "ok",
      storage: result.storage,
      reason: result.reason,
      accepted: result.accepted,
    });
  } catch (error) {
    return c.json(
      {
        status: "error",
        error: error instanceof Error ? error.message : String(error),
      },
      500,
    );
  }
});

assetRoutes.post("/harvest/discard", async (c) => {
  try {
    const body = (await c.req.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const ids = parseIdList(body.pieceIds ?? body.ids ?? body.assetIds);
    if (ids.length === 0) {
      return c.json(
        { status: "error", error: "Provide `{ pieceIds: string[] }`" },
        400,
      );
    }
    const result = await discardHarvestPieces(c.env, ids);
    return c.json({
      status: result.storage === "memory" ? "fallback" : "ok",
      storage: result.storage,
      reason: result.reason,
      discarded: result.discarded,
    });
  } catch (error) {
    return c.json(
      {
        status: "error",
        error: error instanceof Error ? error.message : String(error),
      },
      500,
    );
  }
});

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function parseIdList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean)
    .slice(0, 40);
}
