import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  ImagePlus,
  Library,
  Loader2,
  Link2,
  Scissors,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  acceptHarvestPieces,
  discardHarvestPieces,
  harvestAsset,
  ingestFromFile,
  ingestFromUrl,
  listAssets,
  type AssetRecord,
  type HarvestPiece,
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
  const [busy, setBusy] = useState<
    "list" | "url" | "file" | "place" | "harvest" | "review" | null
  >(null);
  const [harvestingId, setHarvestingId] = useState<string | null>(null);
  const [reviewPieces, setReviewPieces] = useState<HarvestPiece[]>([]);
  const [reviewMeta, setReviewMeta] = useState<{
    source: string;
    model: string;
    parentTitle: string;
  } | null>(null);
  const [selectedPieceIds, setSelectedPieceIds] = useState<Set<string>>(
    () => new Set(),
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

  const handleHarvest = (asset: AssetRecord) =>
    void (async () => {
      setBusy("harvest");
      setHarvestingId(asset.id);
      setError(null);
      try {
        const result = await harvestAsset({ assetId: asset.id });
        setReviewPieces(result.pieces);
        setSelectedPieceIds(new Set(result.pieces.map((p) => p.asset.id)));
        setReviewMeta({
          source: result.source,
          model: result.model,
          parentTitle: result.parent.title,
        });
        setStorage(result.storage);
        setStatus(
          result.source === "local-fallback"
            ? `Harvest fallback (${result.pieces.length} geometric crops) · ${result.reason ?? "AI unavailable"}`
            : `Harvested ${result.pieces.length} piece(s) via ${result.source}`,
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(null);
        setHarvestingId(null);
      }
    })();

  const togglePiece = (id: string) => {
    setSelectedPieceIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleAcceptSelected = () =>
    void (async () => {
      const ids = [...selectedPieceIds];
      if (ids.length === 0) {
        setError("Select at least one piece to accept.");
        return;
      }
      setBusy("review");
      setError(null);
      try {
        const discardIds = reviewPieces
          .map((p) => p.asset.id)
          .filter((id) => !selectedPieceIds.has(id));
        await acceptHarvestPieces(ids);
        if (discardIds.length) {
          await discardHarvestPieces(discardIds);
        }
        setStatus(`Accepted ${ids.length} harvested piece(s) into the library`);
        setReviewPieces([]);
        setReviewMeta(null);
        setSelectedPieceIds(new Set());
        await refresh(query);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(null);
      }
    })();

  const handleDiscardAll = () =>
    void (async () => {
      const ids = reviewPieces.map((p) => p.asset.id);
      if (ids.length === 0) return;
      setBusy("review");
      setError(null);
      try {
        await discardHarvestPieces(ids);
        setStatus("Discarded harvest review");
        setReviewPieces([]);
        setReviewMeta(null);
        setSelectedPieceIds(new Set());
        await refresh(query);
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

      {reviewPieces.length > 0 && (
        <div className="space-y-3 rounded-md border border-orange-500/30 bg-orange-500/5 p-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.12em] text-orange-300">
              <Scissors className="h-3.5 w-3.5" />
              Harvest review
            </div>
            {reviewMeta && (
              <p className="text-[11px] text-slate-500">
                From “{reviewMeta.parentTitle}” · {reviewMeta.source}
                {reviewMeta.model ? ` · ${reviewMeta.model}` : ""}
              </p>
            )}
          </div>

          <div className="space-y-2">
            {reviewPieces.map((piece) => {
              const selected = selectedPieceIds.has(piece.asset.id);
              return (
                <button
                  key={piece.asset.id}
                  type="button"
                  onClick={() => togglePiece(piece.asset.id)}
                  disabled={busy !== null}
                  className={`flex w-full gap-2 overflow-hidden rounded border text-left transition ${
                    selected
                      ? "border-orange-400/60 bg-slate-950/80"
                      : "border-slate-800 bg-slate-950/40 opacity-60"
                  }`}
                >
                  <div className="h-16 w-20 shrink-0 bg-slate-900">
                    <img
                      src={piece.asset.contentUrl}
                      alt={piece.label}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1 py-2 pr-2">
                    <div className="truncate text-sm text-slate-100">
                      {piece.label}
                    </div>
                    <div className="font-mono text-[10px] text-slate-500">
                      score {(piece.score * 100).toFixed(0)}% · {piece.cropMethod}
                    </div>
                  </div>
                  <div className="flex items-center pr-2">
                    {selected ? (
                      <Check className="h-4 w-4 text-orange-400" />
                    ) : (
                      <X className="h-4 w-4 text-slate-600" />
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Button
              size="sm"
              disabled={busy !== null || selectedPieceIds.size === 0}
              onClick={handleAcceptSelected}
            >
              {busy === "review" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Check className="h-4 w-4" />
              )}
              Accept ({selectedPieceIds.size})
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy !== null}
              onClick={handleDiscardAll}
            >
              Discard all
            </Button>
          </div>
        </div>
      )}

      <div className="space-y-2">
        {assets.length === 0 && busy !== "list" && (
          <p className="text-sm text-slate-500">
            No assets yet. Paste a URL or upload an image to build the library,
            then harvest pieces or place items onto the canvas.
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
            {asset.source !== "harvest" && (
              <div className="border-t border-slate-800 px-3 py-2">
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  disabled={busy !== null}
                  onClick={() => handleHarvest(asset)}
                >
                  {busy === "harvest" && harvestingId === asset.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Scissors className="h-4 w-4" />
                  )}
                  AI harvest
                </Button>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
