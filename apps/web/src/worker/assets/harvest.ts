import {
  detectHarvestSubjects,
  type NormalizedBox,
  type VisionDetectResult,
} from "../ai/vision";
import { cropNormalizedBox } from "./crop";
import {
  getAssetBytes,
  getAssetMeta,
  ingestAsset,
  type StorageMode,
  type StoredAsset,
} from "./store";
import type { AssetRecord } from "./types";

export type HarvestPiece = {
  asset: AssetRecord;
  label: string;
  score: number;
  box: NormalizedBox;
  cropMethod: string;
};

export type HarvestResult = {
  status: "ok" | "fallback";
  source: VisionDetectResult["source"];
  model: string;
  gatewayId: string;
  logId: string | null;
  reason?: string;
  storage: StorageMode;
  storageReason?: string;
  parent: AssetRecord;
  pieces: HarvestPiece[];
};

/**
 * Detect subjects on a library source asset, crop pieces, and store them as
 * pending harvest assets (accepted=false) linked via parent_asset_id.
 */
export async function harvestAsset(
  env: Env,
  assetId: string,
  options?: { autoAccept?: boolean },
): Promise<HarvestResult> {
  const meta = await getAssetMeta(env, assetId);
  if (!meta) {
    throw new HarvestError(404, "Source asset not found");
  }
  if (meta.record.source === "harvest") {
    throw new HarvestError(
      400,
      "Cannot harvest from an already-harvested piece — pick a source ingest",
    );
  }

  const bytes = await getAssetBytes(env, assetId);
  if (!bytes) {
    throw new HarvestError(404, "Source asset bytes not found");
  }

  const detection = await detectHarvestSubjects(
    env,
    bytes.bytes,
    bytes.contentType,
  );

  const autoAccept = Boolean(options?.autoAccept);
  const pieces: HarvestPiece[] = [];
  const cropErrors: string[] = [];
  let storage: StorageMode = meta.storage;
  let storageReason = meta.reason;

  for (const box of detection.boxes) {
    try {
      const cropped = await cropNormalizedBox(
        env,
        { bytes: bytes.bytes, contentType: bytes.contentType },
        box,
        meta.record.width && meta.record.height
          ? { width: meta.record.width, height: meta.record.height }
          : null,
      );

      const title = `${meta.record.title} · ${box.label}`;
      const tags = [
        "harvested",
        "pending-review",
        box.label.toLowerCase().replace(/\s+/g, "-"),
        `parent:${assetId}`,
      ];

      const stored: StoredAsset = await ingestAsset(env, {
        bytes: cropped.bytes,
        contentType: cropped.contentType,
        title,
        source: "harvest",
        sourceUrl: meta.record.contentUrl,
        tags,
        width: cropped.width,
        height: cropped.height,
        parentAssetId: assetId,
        accepted: autoAccept,
        r2Prefix: "harvest",
      });

      storage = stored.storage;
      if (stored.reason) storageReason = stored.reason;

      pieces.push({
        asset: stored.record,
        label: box.label,
        score: box.score,
        box,
        cropMethod: cropped.method,
      });
    } catch (error) {
      cropErrors.push(
        `${box.label}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  if (pieces.length === 0) {
    const detail = [
      detection.reason,
      cropErrors.length ? `crop errors: ${cropErrors.slice(0, 3).join("; ")}` : null,
    ]
      .filter(Boolean)
      .join(" · ");
    throw new HarvestError(
      422,
      detail
        ? `Harvest produced no crops (${detail})`
        : "Harvest produced no crops from detected regions",
    );
  }

  return {
    status:
      detection.source === "local-fallback" || storage === "memory"
        ? "fallback"
        : "ok",
    source: detection.source,
    model: detection.model,
    gatewayId: detection.gatewayId,
    logId: detection.logId,
    reason: detection.reason,
    storage,
    storageReason,
    parent: meta.record,
    pieces,
  };
}

export class HarvestError extends Error {
  status: 400 | 404 | 422;
  constructor(status: 400 | 404 | 422, message: string) {
    super(message);
    this.status = status;
    this.name = "HarvestError";
  }
}
