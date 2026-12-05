import { useState, type ReactNode } from "react";
import { Loader2, Sparkles, Wand2 } from "lucide-react";
import type { Document, Layer } from "@thumbnail-editor/editor-core";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  fetchFillSuggestions,
  fetchLayoutIdeas,
  suggestCopy,
  type CopySuggestion,
  type FillSuggestion,
  type LayoutIdea,
} from "@/lib/ai-api";

type Props = {
  document: Document;
  selectedLayer: Layer | null;
  onCommit: (next: Document, selectId?: string | null) => void;
  onPatchSelected: (patch: Partial<Layer>) => void;
};

export function AiAssistPanel({
  document,
  selectedLayer,
  onCommit,
  onPatchSelected,
}: Props) {
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState<"copy" | "layout" | "fill" | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<CopySuggestion[]>([]);
  const [layouts, setLayouts] = useState<LayoutIdea[]>([]);
  const [fills, setFills] = useState<FillSuggestion[]>([]);

  const topic =
    prompt.trim() ||
    (selectedLayer?.type === "text" ? selectedLayer.text : "") ||
    "YouTube thumbnail";

  const run = async (kind: "copy" | "layout" | "fill", action: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    setStatus(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleSuggestCopy = () =>
    void run("copy", async () => {
      const result = await suggestCopy({
        topic,
        currentText:
          selectedLayer?.type === "text" ? selectedLayer.text : undefined,
      });
      setSuggestions(result.suggestions);
      setLayouts([]);
      setFills([]);
      setStatus(sourceLabel(result.source, result.gatewayId, result.reason));
    });

  const handleLayouts = () =>
    void run("layout", async () => {
      const result = await fetchLayoutIdeas({ topic });
      setLayouts(result.ideas);
      setSuggestions([]);
      setFills([]);
      setStatus(sourceLabel(result.source, result.gatewayId, result.reason));
    });

  const handleFills = () =>
    void run("fill", async () => {
      const result = await fetchFillSuggestions({ mood: topic });
      setFills(result.fills);
      setSuggestions([]);
      setLayouts([]);
      setStatus(sourceLabel(result.source, result.gatewayId, result.reason));
    });

  const applyCopy = (text: string) => {
    if (selectedLayer?.type === "text") {
      onPatchSelected({ text });
      return;
    }
    const textLayer = document.layers.find((layer) => layer.type === "text");
    if (!textLayer) {
      setError("Add a text layer (or select one) before applying a headline.");
      return;
    }
    onCommit({
      ...document,
      layers: document.layers.map((layer) =>
        layer.id === textLayer.id && layer.type === "text"
          ? { ...layer, text }
          : layer,
      ),
    });
  };

  const applyLayout = (idea: LayoutIdea) => {
    const textLayer = preferSelected(document, selectedLayer, "text");
    const accentLayer =
      preferSelected(document, selectedLayer, "rect") ??
      preferSelected(document, selectedLayer, "ellipse") ??
      document.layers.find(
        (layer) => layer.type === "rect" || layer.type === "ellipse",
      ) ??
      null;

    const nextLayers = document.layers.map((layer) => {
      if (textLayer && layer.id === textLayer.id && idea.patches.text) {
        return { ...layer, ...idea.patches.text } as Layer;
      }
      if (accentLayer && layer.id === accentLayer.id && idea.patches.accent) {
        return { ...layer, ...idea.patches.accent } as Layer;
      }
      return layer;
    });

    onCommit({
      ...document,
      background: idea.patches.background ?? document.background,
      layers: nextLayers,
    });
  };

  const applyFill = (fill: FillSuggestion) => {
    onCommit({
      ...document,
      background: fill.background,
      layers: document.layers.map((layer) => {
        if (layer.type === "text") {
          return { ...layer, fill: fill.textFill };
        }
        if (layer.type === "rect" || layer.type === "ellipse") {
          return { ...layer, fill: fill.accentFill };
        }
        return layer;
      }),
    });
  };

  return (
    <section className="space-y-4 border-t border-slate-800 px-4 py-4">
      <div className="flex items-center gap-2">
        <Sparkles className="h-4 w-4 text-sky-400" />
        <h2 className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400">
          AI assist
        </h2>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="ai-prompt">Topic / mood</Label>
        <Input
          id="ai-prompt"
          placeholder="e.g. AI coding tips, warm energy"
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
        />
      </div>

      <div className="grid grid-cols-1 gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={busy !== null}
          onClick={handleSuggestCopy}
        >
          {busy === "copy" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Wand2 className="h-4 w-4" />
          )}
          Suggest headlines
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={busy !== null}
          onClick={handleLayouts}
        >
          {busy === "layout" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
          Layout ideas
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={busy !== null}
          onClick={handleFills}
        >
          {busy === "fill" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
          Fill helper
        </Button>
      </div>

      {status && <p className="text-xs text-slate-500">{status}</p>}
      {error && <p className="text-xs text-rose-400">{error}</p>}

      <Separator />

      {suggestions.length > 0 && (
        <ResultBlock title="Headlines">
          {suggestions.map((item) => (
            <button
              key={item.text}
              type="button"
              className="w-full rounded-md border border-slate-800 bg-slate-950/60 px-3 py-2 text-left transition hover:border-sky-500/50 hover:bg-slate-900"
              onClick={() => applyCopy(item.text)}
            >
              <div className="text-sm text-slate-100">{item.text}</div>
              <div className="mt-1 text-[11px] uppercase tracking-wide text-slate-500">
                {item.tone} · apply
              </div>
            </button>
          ))}
        </ResultBlock>
      )}

      {layouts.length > 0 && (
        <ResultBlock title="Layouts">
          {layouts.map((idea) => (
            <button
              key={idea.id}
              type="button"
              className="w-full rounded-md border border-slate-800 bg-slate-950/60 px-3 py-2 text-left transition hover:border-sky-500/50 hover:bg-slate-900"
              onClick={() => applyLayout(idea)}
            >
              <div className="flex items-baseline justify-between gap-2">
                <div className="text-sm text-slate-100">{idea.name}</div>
                <div className="font-mono text-[11px] text-slate-500">
                  {Math.round(idea.confidence * 100)}%
                </div>
              </div>
              {idea.description && (
                <p className="mt-1 text-xs text-slate-400">{idea.description}</p>
              )}
              <div className="mt-1 text-[11px] uppercase tracking-wide text-slate-500">
                apply to layers
              </div>
            </button>
          ))}
        </ResultBlock>
      )}

      {fills.length > 0 && (
        <ResultBlock title="Fills">
          {fills.map((fill) => (
            <button
              key={fill.id}
              type="button"
              className="w-full rounded-md border border-slate-800 bg-slate-950/60 px-3 py-2 text-left transition hover:border-sky-500/50 hover:bg-slate-900"
              onClick={() => applyFill(fill)}
            >
              <div className="flex items-center gap-2">
                <Swatch color={fill.background} />
                <Swatch color={fill.textFill} />
                <Swatch color={fill.accentFill} />
                <div className="text-sm text-slate-100">{fill.name}</div>
              </div>
              {fill.description && (
                <p className="mt-1 text-xs text-slate-400">{fill.description}</p>
              )}
              <div className="mt-1 text-[11px] uppercase tracking-wide text-slate-500">
                apply fills
              </div>
            </button>
          ))}
        </ResultBlock>
      )}

      {!suggestions.length && !layouts.length && !fills.length && (
        <p className="text-sm text-slate-500">
          Generate headlines, layout presets, or color fills. Results apply into
          the canvas layers — API keys never leave the Worker.
        </p>
      )}
    </section>
  );
}

function ResultBlock({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <h3 className="text-[11px] font-medium uppercase tracking-[0.14em] text-slate-500">
        {title}
      </h3>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

function Swatch({ color }: { color: string }) {
  return (
    <span
      className="inline-block h-3.5 w-3.5 rounded-sm border border-white/20"
      style={{ background: color }}
      title={color}
    />
  );
}

function sourceLabel(source: string, gatewayId: string, reason?: string): string {
  if (source === "ai-gateway") {
    return `Via AI Gateway (${gatewayId})`;
  }
  if (reason) {
    return `Local fallback · ${reason}`;
  }
  return `Local fallback · gateway ${gatewayId}`;
}

function preferSelected(
  document: Document,
  selected: Layer | null,
  type: Layer["type"],
): Layer | null {
  if (selected?.type === type) return selected;
  return document.layers.find((layer) => layer.type === type) ?? null;
}
