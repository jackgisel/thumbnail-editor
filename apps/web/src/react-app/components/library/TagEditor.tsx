import { useState, type KeyboardEvent } from "react";
import { X } from "lucide-react";

type Props = {
  tags: string[];
  onChange: (tags: string[]) => void;
  id?: string;
};

function normalize(tag: string) {
  return tag.trim().toLowerCase().replace(/\s+/g, " ");
}

export function TagEditor({ tags, onChange, id }: Props) {
  const [draft, setDraft] = useState("");

  const add = () => {
    const parts = draft.split(",").map(normalize).filter(Boolean);
    if (!parts.length) return;
    const next = [...tags];
    for (const p of parts) if (!next.includes(p)) next.push(p);
    setDraft("");
    if (next.length !== tags.length) onChange(next);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add();
    } else if (e.key === "Backspace" && !draft && tags.length) {
      onChange(tags.slice(0, -1));
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-slate-700 bg-slate-950 p-1.5 focus-within:ring-2 focus-within:ring-sky-400/50">
      {tags.map((tag) => (
        <span
          key={tag}
          className="inline-flex h-7 items-center gap-0.5 rounded-full bg-slate-800 pl-2.5 pr-0.5 text-xs text-slate-200"
        >
          {tag}
          <button
            type="button"
            onClick={() => onChange(tags.filter((t) => t !== tag))}
            aria-label={`Remove tag ${tag}`}
            className="hit-44 relative inline-flex h-6 w-6 items-center justify-center rounded-full text-slate-400 hover:bg-slate-700 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            <X className="h-3 w-3" aria-hidden />
          </button>
        </span>
      ))}
      <input
        id={id}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={add}
        placeholder={tags.length ? "Add tag…" : "Add tags, e.g. shocked face…"}
        className="h-7 min-w-[8rem] flex-1 bg-transparent px-1.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
      />
    </div>
  );
}
