import { extractJson, extractText } from "./gateway";

/** Moondream 3.1 — detect / caption for harvest subject boxes. */
export const DEFAULT_VISION_DETECT_MODEL = "@cf/moondream/moondream3.1-9B-A2B";

/** Llama vision fallback when Moondream detect is unavailable. */
export const DEFAULT_VISION_CHAT_MODEL = "@cf/meta/llama-3.2-11b-vision-instruct";

export type NormalizedBox = {
  /** Normalized 0–1 crop rectangle relative to source image. */
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  score: number;
};

export type VisionDetectResult = {
  boxes: NormalizedBox[];
  model: string;
  gatewayId: string;
  logId: string | null;
  source: "moondream-detect" | "llama-vision" | "local-fallback";
  reason?: string;
};

const THUMBNAIL_TARGETS = [
  "person",
  "face",
  "product",
  "logo",
  "animal",
  "object",
  "text",
];

/**
 * Detect reusable thumbnail subjects in an image via AI Gateway.
 * Falls back to geometric crop regions when AI is unavailable.
 */
export async function detectHarvestSubjects(
  env: Env,
  imageBytes: ArrayBuffer,
  contentType: string,
): Promise<VisionDetectResult> {
  const gatewayId = env.AI_GATEWAY_ID || "default";

  if (!env.AI) {
    return {
      boxes: fallbackBoxes(),
      model: "local-geometry",
      gatewayId,
      logId: null,
      source: "local-fallback",
      reason: "AI binding is not configured",
    };
  }

  const dataUri = toDataUri(imageBytes, contentType);

  try {
    const moondream = await detectWithMoondream(env, dataUri, gatewayId);
    if (moondream.boxes.length > 0) return moondream;
  } catch {
    // try llama vision next
  }

  try {
    const llama = await detectWithLlamaVision(env, dataUri, gatewayId);
    if (llama.boxes.length > 0) return llama;
  } catch (error) {
    return {
      boxes: fallbackBoxes(),
      model: "local-geometry",
      gatewayId,
      logId: null,
      source: "local-fallback",
      reason: errorMessage(error),
    };
  }

  return {
    boxes: fallbackBoxes(),
    model: "local-geometry",
    gatewayId,
    logId: null,
    source: "local-fallback",
    reason: "Vision models returned no usable boxes",
  };
}

async function detectWithMoondream(
  env: Env,
  dataUri: string,
  gatewayId: string,
): Promise<VisionDetectResult> {
  const boxes: NormalizedBox[] = [];
  let logId: string | null = null;

  for (const target of THUMBNAIL_TARGETS) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await env.AI.run(DEFAULT_VISION_DETECT_MODEL as any, {
      task: "detect",
      image: dataUri,
      target,
      max_objects: 4,
    }, {
      gateway: { id: gatewayId, skipCache: false },
    });

    logId =
      typeof env.AI.aiGatewayLogId === "string" ? env.AI.aiGatewayLogId : logId;

    const objects = extractMoondreamObjects(result);
    for (const obj of objects) {
      const box = normalizeAnyBox(obj, target);
      if (box) boxes.push(box);
    }
    if (boxes.length >= 8) break;
  }

  return {
    boxes: dedupeBoxes(boxes).slice(0, 8),
    model: DEFAULT_VISION_DETECT_MODEL,
    gatewayId,
    logId,
    source: "moondream-detect",
  };
}

async function detectWithLlamaVision(
  env: Env,
  dataUri: string,
  gatewayId: string,
): Promise<VisionDetectResult> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const result = await env.AI.run(DEFAULT_VISION_CHAT_MODEL as any, {
    messages: [
      {
        role: "system",
        content:
          "You find useful YouTube thumbnail crop subjects (faces, people, products, logos, props). " +
          'Reply with JSON only: {"pieces":[{"label":"...","x":0.0,"y":0.0,"width":0.0,"height":0.0,"score":0.0}]} ' +
          "Coordinates are normalized 0-1 relative to the image. Return 2-6 pieces. No markdown.",
      },
      {
        role: "user",
        content: [
          {
            type: "text",
            text: "Detect useful crop pieces for a thumbnail asset library. JSON only.",
          },
          { type: "image_url", image_url: { url: dataUri } },
        ],
      },
    ],
    max_tokens: 700,
    image: dataUri,
  }, {
    gateway: { id: gatewayId, skipCache: false },
  });

  const text = extractText(result);
  const parsed = extractJson<{ pieces?: unknown[] }>(text);
  const boxes: NormalizedBox[] = [];
  if (Array.isArray(parsed?.pieces)) {
    for (const piece of parsed.pieces) {
      const box = normalizeAnyBox(piece, "subject");
      if (box) boxes.push(box);
    }
  }

  return {
    boxes: dedupeBoxes(boxes).slice(0, 8),
    model: DEFAULT_VISION_CHAT_MODEL,
    gatewayId,
    logId:
      typeof env.AI.aiGatewayLogId === "string" ? env.AI.aiGatewayLogId : null,
    source: "llama-vision",
  };
}

/** Curated geometric regions so local `pnpm dev` still yields harvest pieces. */
export function fallbackBoxes(): NormalizedBox[] {
  return [
    {
      label: "center-subject",
      x: 0.2,
      y: 0.15,
      width: 0.6,
      height: 0.7,
      score: 0.55,
    },
    {
      label: "left-third",
      x: 0.05,
      y: 0.1,
      width: 0.4,
      height: 0.8,
      score: 0.45,
    },
    {
      label: "right-third",
      x: 0.55,
      y: 0.1,
      width: 0.4,
      height: 0.8,
      score: 0.45,
    },
    {
      label: "upper-focus",
      x: 0.15,
      y: 0.05,
      width: 0.7,
      height: 0.45,
      score: 0.4,
    },
  ];
}

function extractMoondreamObjects(result: unknown): unknown[] {
  if (!result || typeof result !== "object") return [];
  const record = result as Record<string, unknown>;
  if (Array.isArray(record.objects)) return record.objects;
  if (record.result && typeof record.result === "object") {
    const nested = record.result as Record<string, unknown>;
    if (Array.isArray(nested.objects)) return nested.objects;
  }
  return [];
}

function normalizeAnyBox(value: unknown, fallbackLabel: string): NormalizedBox | null {
  if (!value || typeof value !== "object") return null;
  const obj = value as Record<string, unknown>;

  const label =
    asString(obj.label) ||
    asString(obj.target) ||
    asString(obj.class) ||
    asString(obj.name) ||
    fallbackLabel;

  const scoreRaw = asNumber(obj.score) ?? asNumber(obj.confidence) ?? 0.7;

  // Moondream / DETR style: x_min,y_min,x_max,y_max (often 0-1)
  const xMin = asNumber(obj.x_min) ?? asNumber(obj.xmin) ?? asNumber(obj.left);
  const yMin = asNumber(obj.y_min) ?? asNumber(obj.ymin) ?? asNumber(obj.top);
  const xMax = asNumber(obj.x_max) ?? asNumber(obj.xmax) ?? asNumber(obj.right);
  const yMax = asNumber(obj.y_max) ?? asNumber(obj.ymax) ?? asNumber(obj.bottom);

  if (
    xMin !== null &&
    yMin !== null &&
    xMax !== null &&
    yMax !== null
  ) {
    const x = clamp01(Math.min(xMin, xMax));
    const y = clamp01(Math.min(yMin, yMax));
    const width = clamp01(Math.abs(xMax - xMin));
    const height = clamp01(Math.abs(yMax - yMin));
    if (width < 0.05 || height < 0.05) return null;
    return { x, y, width, height, label, score: clamp01(scoreRaw) };
  }

  // Explicit x,y,width,height (normalized or pixel — treat >1 as needs context; skip pixels here)
  const x = asNumber(obj.x);
  const y = asNumber(obj.y);
  const width = asNumber(obj.width) ?? asNumber(obj.w);
  const height = asNumber(obj.height) ?? asNumber(obj.h);
  if (x !== null && y !== null && width !== null && height !== null) {
    if (x > 1.5 || y > 1.5 || width > 1.5 || height > 1.5) return null;
    const nx = clamp01(x);
    const ny = clamp01(y);
    const nw = clamp01(width);
    const nh = clamp01(height);
    if (nw < 0.05 || nh < 0.05) return null;
    return { x: nx, y: ny, width: nw, height: nh, label, score: clamp01(scoreRaw) };
  }

  // Nested box object
  if (obj.box && typeof obj.box === "object") {
    return normalizeAnyBox({ ...(obj.box as object), label, score: scoreRaw }, fallbackLabel);
  }
  if (obj.bbox && typeof obj.bbox === "object") {
    return normalizeAnyBox({ ...(obj.bbox as object), label, score: scoreRaw }, fallbackLabel);
  }

  return null;
}

function dedupeBoxes(boxes: NormalizedBox[]): NormalizedBox[] {
  const sorted = [...boxes].sort((a, b) => b.score - a.score);
  const kept: NormalizedBox[] = [];
  for (const box of sorted) {
    const overlaps = kept.some((other) => iou(box, other) > 0.55);
    if (!overlaps) kept.push(box);
  }
  return kept;
}

function iou(a: NormalizedBox, b: NormalizedBox): number {
  const ax2 = a.x + a.width;
  const ay2 = a.y + a.height;
  const bx2 = b.x + b.width;
  const by2 = b.y + b.height;
  const ix = Math.max(0, Math.min(ax2, bx2) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(ay2, by2) - Math.max(a.y, b.y));
  const inter = ix * iy;
  const union = a.width * a.height + b.width * b.height - inter;
  return union <= 0 ? 0 : inter / union;
}

function toDataUri(bytes: ArrayBuffer, contentType: string): string {
  const type = contentType.startsWith("image/") ? contentType : "image/jpeg";
  const u8 = new Uint8Array(bytes);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < u8.length; i += chunk) {
    binary += String.fromCharCode(...u8.subarray(i, i + chunk));
  }
  // btoa is available in Workers
  return `data:${type};base64,${btoa(binary)}`;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
