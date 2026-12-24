/**
 * Bulk-imports thumbnail screenshots into the library.
 *
 *   pnpm ingest <dir|files...> [--url https://thumbnails.jackpacklabs.com] [--concurrency 4]
 *
 * Token: THUMBNAILS_TOKEN env var, or ~/.config/thumbnail-editor/token.
 * Each image gets a 640px-wide WebP preview (used by the AI analysis and the library grid).
 */
import { readFile, readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import sharp from "sharp";
import { extractPalette } from "../apps/web/src/shared/palette";

const DEFAULT_URL = "https://thumbnails.jackpacklabs.com";
const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".heic", ".heif"]);
const MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".heic": "image/heic",
  ".heif": "image/heif",
};
const MAX_BYTES = 25 * 1024 * 1024;

interface Options {
  url: string;
  concurrency: number;
  paths: string[];
}

function parseArgs(argv: string[]): Options {
  const opts: Options = { url: DEFAULT_URL, concurrency: 4, paths: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--url") opts.url = argv[++i] ?? opts.url;
    else if (arg.startsWith("--url=")) opts.url = arg.slice(6);
    else if (arg === "--concurrency") opts.concurrency = Number(argv[++i]);
    else if (arg.startsWith("--concurrency=")) opts.concurrency = Number(arg.slice(14));
    else if (arg === "-h" || arg === "--help") {
      console.log("Usage: pnpm ingest <dir|files...> [--url URL] [--concurrency N]");
      process.exit(0);
    } else if (arg !== "--") opts.paths.push(arg);
  }
  if (!Number.isInteger(opts.concurrency) || opts.concurrency < 1) opts.concurrency = 4;
  opts.url = opts.url.replace(/\/+$/, "");
  return opts;
}

async function readToken(): Promise<string> {
  const fromEnv = process.env.THUMBNAILS_TOKEN?.trim();
  if (fromEnv) return fromEnv;
  const file = join(homedir(), ".config", "thumbnail-editor", "token");
  try {
    const token = (await readFile(file, "utf8")).trim();
    if (token) return token;
  } catch {
    // fall through
  }
  throw new Error(`No token: set THUMBNAILS_TOKEN or write it to ${file}`);
}

async function collect(paths: string[]): Promise<string[]> {
  const out: string[] = [];
  async function walk(p: string): Promise<void> {
    const s = await stat(p);
    if (s.isDirectory()) {
      const entries = await readdir(p, { withFileTypes: true });
      for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (e.name.startsWith(".")) continue;
        await walk(join(p, e.name));
      }
    } else if (s.isFile() && IMAGE_EXTS.has(extname(p).toLowerCase())) {
      out.push(p);
    }
  }
  for (const p of paths) await walk(resolve(p));
  return [...new Set(out)];
}

type Outcome = "new" | "duplicate" | "failed" | "skipped";

async function importOne(file: string, opts: Options, token: string): Promise<{ outcome: Outcome; detail: string }> {
  const ext = extname(file).toLowerCase();
  const bytes = await readFile(file);
  if (bytes.byteLength > MAX_BYTES) return { outcome: "skipped", detail: "larger than 25 MB" };

  let preview: Buffer;
  let colors: string[] = [];
  let width: number | undefined;
  let height: number | undefined;
  try {
    // First frame only for GIFs; rotate() applies EXIF orientation.
    const image = sharp(bytes, { pages: 1 }).rotate();
    const meta = await image.metadata();
    width = meta.autoOrient?.width ?? meta.width;
    height = meta.autoOrient?.height ?? meta.height;
    preview = await image.clone().resize({ width: 640, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
    const sample = await image.clone().resize(64, 36, { fit: "fill" }).ensureAlpha().raw().toBuffer();
    colors = extractPalette(sample);
  } catch (err) {
    if (ext === ".heic" || ext === ".heif") return { outcome: "skipped", detail: "HEIC not supported by this sharp build" };
    return { outcome: "failed", detail: `could not decode: ${(err as Error).message}` };
  }

  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(bytes)], { type: MIME[ext] ?? "application/octet-stream" }), basename(file));
  form.append("preview", new Blob([new Uint8Array(preview)], { type: "image/webp" }), "preview.webp");
  if (width) form.append("width", String(width));
  if (height) form.append("height", String(height));
  if (colors.length) form.append("colors", JSON.stringify(colors));

  for (let attempt = 1; ; attempt += 1) {
    const res = await fetch(`${opts.url}/api/thumbnails`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: form,
    }).catch((err: Error) => err);
    if (res instanceof Error) {
      if (attempt < 3) continue;
      return { outcome: "failed", detail: res.message };
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      await new Promise((r) => setTimeout(r, 1000 * attempt));
      continue;
    }
    const body = (await res.json().catch(() => ({}))) as {
      duplicate?: boolean;
      thumbnail?: { id: string };
      error?: string;
      detail?: string;
    };
    if (res.status === 401) throw new Error("Unauthorized: check your token");
    if (!res.ok) return { outcome: "failed", detail: `HTTP ${res.status} ${body.error ?? ""} ${body.detail ?? ""}`.trim() };
    return { outcome: body.duplicate ? "duplicate" : "new", detail: body.thumbnail?.id ?? "" };
  }
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.paths.length === 0) {
    console.error("Usage: pnpm ingest <dir|files...> [--url URL] [--concurrency N]");
    process.exit(1);
  }
  const token = await readToken();
  const files = await collect(opts.paths);
  if (files.length === 0) {
    console.log("No images found.");
    return;
  }
  console.log(`Importing ${files.length} image(s) to ${opts.url} with concurrency ${opts.concurrency}`);

  const counts: Record<Outcome, number> = { new: 0, duplicate: 0, failed: 0, skipped: 0 };
  const failures: string[] = [];
  let done = 0;
  let next = 0;
  const pad = String(files.length).length;

  async function worker(): Promise<void> {
    while (next < files.length) {
      const file = files[next++];
      let result: { outcome: Outcome; detail: string };
      try {
        result = await importOne(file, opts, token);
      } catch (err) {
        if ((err as Error).message.startsWith("Unauthorized")) throw err;
        result = { outcome: "failed", detail: (err as Error).message };
      }
      counts[result.outcome] += 1;
      done += 1;
      if (result.outcome === "failed" || result.outcome === "skipped") failures.push(`${file}: ${result.detail}`);
      console.log(`[${String(done).padStart(pad)}/${files.length}] ${result.outcome.padEnd(9)} ${basename(file)}${result.detail ? `  ${result.detail}` : ""}`);
    }
  }

  await Promise.all(Array.from({ length: Math.min(opts.concurrency, files.length) }, worker));

  console.log(`\nDone: ${counts.new} new, ${counts.duplicate} duplicate, ${counts.skipped} skipped, ${counts.failed} failed.`);
  if (failures.length) console.log(`\nProblems:\n  ${failures.join("\n  ")}`);
  if (counts.new > 0) console.log("AI analysis runs in the background; check progress in the library.");
  if (counts.failed > 0) process.exitCode = 1;
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});
