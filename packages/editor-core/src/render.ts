import type { Document, Layer } from "./types";

const imageCache = new Map<string, HTMLImageElement>();

export function preloadImage(src: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(src);
  if (cached?.complete) return Promise.resolve(cached);

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      imageCache.set(src, img);
      resolve(img);
    };
    img.onerror = reject;
    img.src = src;
    imageCache.set(src, img);
  });
}

function drawLayer(
  ctx: CanvasRenderingContext2D,
  layer: Layer,
): void {
  if (!layer.visible) return;

  ctx.save();
  ctx.globalAlpha = layer.opacity;

  if (layer.rotation) {
    const cx = layer.x + layer.width / 2;
    const cy = layer.y + layer.height / 2;
    ctx.translate(cx, cy);
    ctx.rotate((layer.rotation * Math.PI) / 180);
    ctx.translate(-cx, -cy);
  }

  switch (layer.type) {
    case "image": {
      const img = imageCache.get(layer.src);
      if (img?.complete) {
        ctx.drawImage(img, layer.x, layer.y, layer.width, layer.height);
      } else {
        ctx.fillStyle = "#1e293b";
        ctx.fillRect(layer.x, layer.y, layer.width, layer.height);
        void preloadImage(layer.src);
      }
      break;
    }
    case "rect": {
      ctx.fillStyle = layer.fill;
      ctx.fillRect(layer.x, layer.y, layer.width, layer.height);
      if (layer.strokeWidth > 0 && layer.stroke !== "transparent") {
        ctx.strokeStyle = layer.stroke;
        ctx.lineWidth = layer.strokeWidth;
        ctx.strokeRect(layer.x, layer.y, layer.width, layer.height);
      }
      break;
    }
    case "ellipse": {
      ctx.beginPath();
      ctx.ellipse(
        layer.x + layer.width / 2,
        layer.y + layer.height / 2,
        layer.width / 2,
        layer.height / 2,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fillStyle = layer.fill;
      ctx.fill();
      if (layer.strokeWidth > 0 && layer.stroke !== "transparent") {
        ctx.strokeStyle = layer.stroke;
        ctx.lineWidth = layer.strokeWidth;
        ctx.stroke();
      }
      break;
    }
    case "text": {
      ctx.fillStyle = layer.fill;
      ctx.font = `${layer.fontWeight} ${layer.fontSize}px "${layer.fontFamily}", system-ui, sans-serif`;
      ctx.textAlign = layer.align;
      ctx.textBaseline = "top";
      const textX =
        layer.align === "center"
          ? layer.x + layer.width / 2
          : layer.align === "right"
            ? layer.x + layer.width
            : layer.x;
      wrapText(ctx, layer.text, textX, layer.y, layer.width, layer.fontSize * 1.2);
      break;
    }
  }

  ctx.restore();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
): void {
  const words = text.split(/\s+/);
  let line = "";
  let cursorY = y;

  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, cursorY);
      line = word;
      cursorY += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, cursorY);
}

export function renderDocument(
  ctx: CanvasRenderingContext2D,
  doc: Document,
): void {
  ctx.clearRect(0, 0, doc.width, doc.height);
  ctx.fillStyle = doc.background;
  ctx.fillRect(0, 0, doc.width, doc.height);
  for (const layer of doc.layers) {
    drawLayer(ctx, layer);
  }
}

export function drawSelection(
  ctx: CanvasRenderingContext2D,
  layer: Layer,
): void {
  ctx.save();
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.strokeRect(layer.x, layer.y, layer.width, layer.height);
  ctx.setLineDash([]);
  ctx.fillStyle = "#f8fafc";
  ctx.strokeStyle = "#0ea5e9";
  const handles = [
    [layer.x, layer.y],
    [layer.x + layer.width, layer.y],
    [layer.x, layer.y + layer.height],
    [layer.x + layer.width, layer.y + layer.height],
    [layer.x + layer.width / 2, layer.y],
    [layer.x + layer.width / 2, layer.y + layer.height],
    [layer.x, layer.y + layer.height / 2],
    [layer.x + layer.width, layer.y + layer.height / 2],
  ];
  for (const [hx, hy] of handles) {
    ctx.fillRect(hx - 5, hy - 5, 10, 10);
    ctx.strokeRect(hx - 5, hy - 5, 10, 10);
  }
  ctx.restore();
}

export async function exportDocumentPng(doc: Document): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = doc.width;
  canvas.height = doc.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not create canvas context");

  await Promise.all(
    doc.layers
      .filter((layer) => layer.type === "image")
      .map((layer) => preloadImage(layer.src)),
  );

  renderDocument(ctx, doc);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) reject(new Error("PNG export failed"));
      else resolve(blob);
    }, "image/png");
  });
}
