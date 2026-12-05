/**
 * Dominant-color extraction from raw RGBA pixels. Shared by the browser
 * uploader and the CLI importer, because vision models guess hex values badly.
 * Feed it a small downsample (e.g. 64×36); cost is linear in pixel count.
 */
export function extractPalette(rgba: ArrayLike<number>, max = 5, minDistance = 56): string[] {
  const buckets = new Map<number, { r: number; g: number; b: number; n: number }>();
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
      bucket.n += 1;
    } else {
      buckets.set(key, { r, g, b, n: 1 });
    }
  }
  const ranked = [...buckets.values()]
    .map(({ r, g, b, n }) => ({ r: r / n, g: g / n, b: b / n, n }))
    .sort((a, b) => b.n - a.n);
  const picked: { r: number; g: number; b: number }[] = [];
  for (const c of ranked) {
    if (picked.length >= max) break;
    if (picked.every((p) => Math.hypot(p.r - c.r, p.g - c.g, p.b - c.b) >= minDistance)) picked.push(c);
  }
  return picked.map(({ r, g, b }) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`);
}
