import { useCallback, useEffect, useRef, useState } from "react";
import { ImagePlus, Library, Loader2, Link2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  ingestFromFile,
  ingestFromUrl,
  listAssets,
  type AssetRecord,
} from "@/lib/assets-api";

type Props = {
  onPlaceAsset: (asset: AssetRecord) => void | Promise<void>;
};

export function AssetLibraryPanel({ onPlaceAsset }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [query, setQuery] = useState("");
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [tags, setTags] = useState("");
  const [storage, setStorage] = useState<"r2+d1" | "memory" | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"list" | "url" | "file" | "place" | null>(
    null,
  );

  const refresh = useCallback(async (q?: string) => {
    setBusy("list");
    setError(null);
    try {
      const result = await listAssets(q);
      setAssets(result.assets);
      setStorage(result.storage);
      if (result.storage === "memory") {
        setStatus(
          result.reason
            ? `Local memory fallback · ${result.reason}`
            : "Local memory fallback (R2/D1 unavailable)",
        );
      } else {
        setStatus(`R2 + D1 · ${result.assets.length} asset(s)`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy((current) => (current === "list" ? null : current));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleSearch = () => {
    void refresh(query);
  };

  const handleUrlIngest = () =>
    void (async () => {
      if (!url.trim()) {
        setError("Paste an image URL first.");
        return;
      }
      setBusy("url");
      setError(null);
      try {
        const result = await ingestFromUrl({
          url: url.trim(),
          title: title.trim() || undefined,
          tags: tags
            .split(",")
            .map((tag) => tag.trim())
            .filter(Boolean),
        });
        setUrl("");
        setStorage(result.storage);
        setStatus(
          result.storage === "memory"
            ? `Ingested to memory · ${result.asset.title}`
            : `Ingested to R2/D1 · ${result.asset.title}`,
        );
        await refresh(query);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(null);
      }
    })();

  const handleFileIngest = (file: File) =>
    void (async () => {
      setBusy("file");
      setError(null);
      try {
        const result = await ingestFromFile({
          file,
          title: title.trim() || undefined,
          tags: tags.trim() || undefined,
        });
        setStorage(result.storage);
        setStatus(
          result.storage === "memory"
            ? `Uploaded to memory · ${result.asset.title}`
            : `Uploaded to R2/D1 · ${result.asset.title}`,
        );
        await refresh(query);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(null);
      }
    })();

  const handlePlace = (asset: AssetRecord) =>
    void (async () => {
      setBusy("place");
      setError(null);
      try {
        await onPlaceAsset(asset);
        setStatus(`Placed “${asset.title}” on canvas`);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(null);
      }
    })();

  return (
    <section className="space-y-4 border-t border-slate-800 px-4 py-4">
      <div className="flex items-center gap-2">
        <Library className="h-4 w-4 text-orange-400" />
        <h2 className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400">
          Asset library
        </h2>
        {storage && (
          <span className="ml-auto font-mono text-[10px] uppercase text-slate-500">
            {storage}
          </span>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="asset-url">Paste image URL</Label>
        <Input
          id="asset-url"
          placeholder="https://…"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              handleUrlIngest();
            }
          }}
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5">
          <Label htmlFor="asset-title">Title</Label>
          <Input
            id="asset-title"
            placeholder="Optional"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="asset-tags">Tags</Label>
          <Input
            id="asset-tags"
            placeholder="face, bg"
            value={tags}
            onChange={(event) => setTags(event.target.value)}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={busy !== null}
          onClick={handleUrlIngest}
        >
          {busy === "url" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Link2 className="h-4 w-4" />
          )}
          Ingest URL
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={busy !== null}
          onClick={() => fileRef.current?.click()}
        >
          {busy === "file" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Upload className="h-4 w-4" />
          )}
          Upload file
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) handleFileIngest(file);
            event.target.value = "";
          }}
        />
      </div>

      <Separator />

      <div className="flex gap-2">
        <Input
          placeholder="Search title / tags"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              handleSearch();
            }
          }}
        />
        <Button
          variant="ghost"
          size="sm"
          disabled={busy !== null}
          onClick={handleSearch}
        >
          {busy === "list" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            "Search"
          )}
        </Button>
      </div>

      {status && <p className="text-xs text-slate-500">{status}</p>}
      {error && <p className="text-xs text-rose-400">{error}</p>}

      <div className="space-y-2">
        {assets.length === 0 && busy !== "list" && (
          <p className="text-sm text-slate-500">
            No assets yet. Paste a URL or upload an image to build the library,
            then place items onto the canvas.
          </p>
        )}
        {assets.map((asset) => (
          <div
            key={asset.id}
            className="overflow-hidden rounded-md border border-slate-800 bg-slate-950/60"
          >
            <button
              type="button"
              className="block w-full text-left transition hover:bg-slate-900/80"
              onClick={() => handlePlace(asset)}
              disabled={busy !== null}
              title="Place on canvas"
            >
              <div className="relative aspect-video bg-slate-900">
                <img
                  src={asset.contentUrl}
                  alt={asset.title}
                  className="h-full w-full object-cover"
                  loading="lazy"
                />
              </div>
              <div className="space-y-1 px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm text-slate-100">
                    {asset.title}
                  </span>
                  <ImagePlus className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                </div>
                <div className="flex flex-wrap gap-1">
                  <span className="font-mono text-[10px] uppercase text-slate-500">
                    {asset.source}
                  </span>
                  {asset.tags.slice(0, 4).map((tag) => (
                    <span
                      key={tag}
                      className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
