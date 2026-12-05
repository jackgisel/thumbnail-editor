import { decode as decodeJpeg, encode as encodeJpeg } from "jpeg-js";
import type { NormalizedBox } from "../ai/vision";

export type PixelBox = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type CropResult = {
  bytes: ArrayBuffer;
  contentType: "image/png" | "image/jpeg";
  width: number;
  height: number;
  method: "images-binding" | "jpeg-js" | "png-raw";
};

type RgbaImage = {
  width: number;
  height: number;
  /** RGBA row-major pixels */
  data: Uint8Array;
};

/**
 * Crop a normalized box out of source image bytes.
 * Prefers the Cloudflare Images binding when present; otherwise pure JS
 * so local `pnpm dev` still works without remote Images.
 */
export async function cropNormalizedBox(
  env: Env,
  source: { bytes: ArrayBuffer; contentType: string },
  box: NormalizedBox,
  imageSize?: { width: number; height: number } | null,
): Promise<CropResult> {
  const size = imageSize ?? probeImageSize(source.bytes, source.contentType);
  if (!size || size.width < 2 || size.height < 2) {
    throw new Error("Unable to determine source image dimensions for crop");
  }

  const pixel = toPixelBox(box, size.width, size.height);

  const images = (env as Env & { IMAGES?: ImagesBindingLike }).IMAGES;
  if (images?.input) {
    try {
      return await cropWithImages(images, source.bytes, pixel);
    } catch {
      // fall through to pure JS
    }
  }

  const decoded = await decodeRgba(source.bytes, source.contentType);
  return encodeCrop(decoded, pixel);
}

export function toPixelBox(
  box: NormalizedBox,
  imageWidth: number,
  imageHeight: number,
): PixelBox {
  const left = Math.max(0, Math.floor(box.x * imageWidth));
  const top = Math.max(0, Math.floor(box.y * imageHeight));
  let width = Math.max(1, Math.round(box.width * imageWidth));
  let height = Math.max(1, Math.round(box.height * imageHeight));
  if (left + width > imageWidth) width = Math.max(1, imageWidth - left);
  if (top + height > imageHeight) height = Math.max(1, imageHeight - top);
  if (width < 32 && imageWidth >= 32) {
    width += Math.min(32 - width, imageWidth - left - width);
  }
  if (height < 32 && imageHeight >= 32) {
    height += Math.min(32 - height, imageHeight - top - height);
  }
  return { left, top, width, height };
}

export function probeImageSize(
  bytes: ArrayBuffer,
  contentType: string,
): { width: number; height: number } | null {
  const type = contentType.toLowerCase();
  if (type.includes("png") || looksLikePng(bytes)) {
    return readPngSize(bytes);
  }
  if (type.includes("jpeg") || type.includes("jpg") || looksLikeJpeg(bytes)) {
    return readJpegSize(bytes);
  }
  return readPngSize(bytes) ?? readJpegSize(bytes);
}

async function decodeRgba(
  bytes: ArrayBuffer,
  contentType: string,
): Promise<RgbaImage> {
  const type = contentType.toLowerCase();
  if (type.includes("png") || looksLikePng(bytes)) {
    return decodePngRgba(bytes);
  }
  if (type.includes("jpeg") || type.includes("jpg") || looksLikeJpeg(bytes)) {
    const decoded = decodeJpeg(new Uint8Array(bytes), { useTArray: true });
    return {
      width: decoded.width,
      height: decoded.height,
      data: Uint8Array.from(decoded.data),
    };
  }
  try {
    return await decodePngRgba(bytes);
  } catch {
    const decoded = decodeJpeg(new Uint8Array(bytes), { useTArray: true });
    return {
      width: decoded.width,
      height: decoded.height,
      data: Uint8Array.from(decoded.data),
    };
  }
}

function encodeCrop(image: RgbaImage, pixel: PixelBox): CropResult {
  const left = Math.min(pixel.left, image.width - 1);
  const top = Math.min(pixel.top, image.height - 1);
  const cropW = Math.min(pixel.width, image.width - left);
  const cropH = Math.min(pixel.height, image.height - top);
  const out = new Uint8Array(cropW * cropH * 4);

  for (let y = 0; y < cropH; y++) {
    for (let x = 0; x < cropW; x++) {
      const src = ((top + y) * image.width + (left + x)) * 4;
      const dst = (y * cropW + x) * 4;
      out[dst] = image.data[src];
      out[dst + 1] = image.data[src + 1];
      out[dst + 2] = image.data[src + 2];
      out[dst + 3] = image.data[src + 3] ?? 255;
    }
  }

  // Prefer JPEG encode (jpeg-js is pure and Workers-friendly) for harvest pieces.
  const encoded = encodeJpeg({ data: out, width: cropW, height: cropH }, 88);
  const jpegBytes = Uint8Array.from(encoded.data);
  return {
    bytes: jpegBytes.buffer.slice(
      jpegBytes.byteOffset,
      jpegBytes.byteOffset + jpegBytes.byteLength,
    ) as ArrayBuffer,
    contentType: "image/jpeg",
    width: cropW,
    height: cropH,
    method: "jpeg-js",
  };
}

async function cropWithImages(
  images: ImagesBindingLike,
  bytes: ArrayBuffer,
  pixel: PixelBox,
): Promise<CropResult> {
  const output = await images
    .input(bytes)
    .transform({
      trim: {
        mode: "area",
        left: pixel.left,
        top: pixel.top,
        width: pixel.width,
        height: pixel.height,
      },
    })
    .output({ format: "image/png" });

  const response = await output.response();
  const cropped = await response.arrayBuffer();
  return {
    bytes: cropped,
    contentType: "image/png",
    width: pixel.width,
    height: pixel.height,
    method: "images-binding",
  };
}

function looksLikePng(bytes: ArrayBuffer): boolean {
  const u8 = new Uint8Array(bytes);
  return (
    u8.length >= 8 &&
    u8[0] === 0x89 &&
    u8[1] === 0x50 &&
    u8[2] === 0x4e &&
    u8[3] === 0x47
  );
}

function looksLikeJpeg(bytes: ArrayBuffer): boolean {
  const u8 = new Uint8Array(bytes);
  return u8.length >= 3 && u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff;
}

function readPngSize(bytes: ArrayBuffer): { width: number; height: number } | null {
  if (!looksLikePng(bytes) || bytes.byteLength < 24) return null;
  const view = new DataView(bytes);
  // signature(8) + len(4) + type(4) + width/height
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (!width || !height) return null;
  return { width, height };
}

function readJpegSize(bytes: ArrayBuffer): { width: number; height: number } | null {
  const u8 = new Uint8Array(bytes);
  if (!looksLikeJpeg(bytes)) return null;
  let offset = 2;
  while (offset + 9 < u8.length) {
    if (u8[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = u8[offset + 1];
    if (marker === 0xd9 || marker === 0xda) break;
    const length = (u8[offset + 2] << 8) | u8[offset + 3];
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      const height = (u8[offset + 5] << 8) | u8[offset + 6];
      const width = (u8[offset + 7] << 8) | u8[offset + 8];
      if (width && height) return { width, height };
      return null;
    }
    offset += 2 + length;
  }
  return null;
}

/**
 * Minimal PNG decoder for 8-bit greyscale / RGB / RGBA (no interlacing).
 * Uses DecompressionStream so we do not depend on pngjs inside workerd.
 */
async function decodePngRgba(bytes: ArrayBuffer): Promise<RgbaImage> {
  const size = readPngSize(bytes);
  if (!size) throw new Error("Invalid PNG");

  const u8 = new Uint8Array(bytes);
  let offset = 8;
  let colorType = -1;
  let bitDepth = 8;
  const idatParts: Uint8Array[] = [];

  while (offset + 8 <= u8.length) {
    const view = new DataView(bytes, offset);
    const length = view.getUint32(0);
    const type = String.fromCharCode(
      u8[offset + 4],
      u8[offset + 5],
      u8[offset + 6],
      u8[offset + 7],
    );
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > u8.length) break;

    if (type === "IHDR") {
      bitDepth = u8[dataStart + 8];
      colorType = u8[dataStart + 9];
      const interlace = u8[dataStart + 12];
      if (bitDepth !== 8) throw new Error(`Unsupported PNG bit depth: ${bitDepth}`);
      if (interlace !== 0) throw new Error("Interlaced PNG not supported for crop");
      if (![0, 2, 4, 6].includes(colorType)) {
        throw new Error(`Unsupported PNG color type: ${colorType}`);
      }
    } else if (type === "IDAT") {
      idatParts.push(u8.subarray(dataStart, dataEnd));
    } else if (type === "IEND") {
      break;
    }

    offset = dataEnd + 4;
  }

  if (!idatParts.length) throw new Error("PNG missing IDAT");

  const compressed = concatBytes(idatParts);
  const inflated = await inflate(compressed);
  const channels = colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 4 ? 2 : 4;
  const stride = size.width * channels + 1;
  const expected = stride * size.height;
  if (inflated.length < expected) {
    throw new Error("PNG inflate produced incomplete image data");
  }

  const rgba = new Uint8Array(size.width * size.height * 4);
  for (let y = 0; y < size.height; y++) {
    const rowStart = y * stride;
    const filter = inflated[rowStart];
    if (filter !== 0) {
      // Apply Paeth/Sub/Up/Average for common filters
      applyPngFilter(inflated, rowStart, stride, channels, y === 0 ? null : inflated.subarray((y - 1) * stride, y * stride));
    }
    for (let x = 0; x < size.width; x++) {
      const src = rowStart + 1 + x * channels;
      const dst = (y * size.width + x) * 4;
      if (colorType === 0) {
        const g = inflated[src];
        rgba[dst] = g;
        rgba[dst + 1] = g;
        rgba[dst + 2] = g;
        rgba[dst + 3] = 255;
      } else if (colorType === 2) {
        rgba[dst] = inflated[src];
        rgba[dst + 1] = inflated[src + 1];
        rgba[dst + 2] = inflated[src + 2];
        rgba[dst + 3] = 255;
      } else if (colorType === 4) {
        const g = inflated[src];
        rgba[dst] = g;
        rgba[dst + 1] = g;
        rgba[dst + 2] = g;
        rgba[dst + 3] = inflated[src + 1];
      } else {
        rgba[dst] = inflated[src];
        rgba[dst + 1] = inflated[src + 1];
        rgba[dst + 2] = inflated[src + 2];
        rgba[dst + 3] = inflated[src + 3];
      }
    }
  }

  return { width: size.width, height: size.height, data: rgba };
}

function applyPngFilter(
  data: Uint8Array,
  rowStart: number,
  stride: number,
  channels: number,
  prevRow: Uint8Array | null,
): void {
  const filter = data[rowStart];
  const row = data.subarray(rowStart + 1, rowStart + stride);
  const bpp = channels;
  for (let i = 0; i < row.length; i++) {
    const left = i >= bpp ? row[i - bpp] : 0;
    const up = prevRow ? prevRow[i + 1] : 0;
    const upLeft = prevRow && i >= bpp ? prevRow[i + 1 - bpp] : 0;
    let val = row[i];
    if (filter === 1) val = (val + left) & 255; // Sub
    else if (filter === 2) val = (val + up) & 255; // Up
    else if (filter === 3) val = (val + ((left + up) >> 1)) & 255; // Average
    else if (filter === 4) val = (val + paeth(left, up, upLeft)) & 255; // Paeth
    row[i] = val;
  }
  data[rowStart] = 0;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("DecompressionStream unavailable for PNG inflate");
  }
  const stream = new Blob([data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer])
    .stream()
    .pipeThrough(new DecompressionStream("deflate"));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Minimal typing for optional Images binding (not required in wrangler). */
type ImagesBindingLike = {
  info?: (stream: ArrayBuffer | ReadableStream) => Promise<{
    width?: number;
    height?: number;
  }>;
  input: (stream: ArrayBuffer | ReadableStream) => {
    transform: (options: Record<string, unknown>) => {
      output: (options: { format: string }) => Promise<{
        response: () => Promise<Response>;
      }>;
    };
  };
};
