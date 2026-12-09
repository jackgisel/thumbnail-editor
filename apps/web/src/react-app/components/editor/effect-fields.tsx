import { useId } from "react";
import { Plus, X } from "lucide-react";
import {
  LIMITS,
  type Gradient,
  type Shadow,
  type TextHighlight,
} from "@thumbnail-editor/editor-core";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ColorField, NumberField, SelectField, Toggle } from "./fields";

/* ------------------------------------------------------------------ */
/* Shadow / glow                                                        */
/* ------------------------------------------------------------------ */

export const DROP_SHADOW: Shadow = { color: "rgba(0,0,0,0.6)", blur: 24, offsetX: 0, offsetY: 10 };
export const GLOW: Shadow = { color: "#facc15", blur: 40, offsetX: 0, offsetY: 0 };

/**
 * Shadow toggle with a "Shadow / Glow" switch. A glow is a zero-offset
 * shadow, so picking Glow just zeroes the offset and brightens the color.
 */
export function ShadowFields({
  shadow,
  onChange,
  label = "Shadow or glow",
}: {
  shadow: Shadow | undefined;
  onChange: (shadow: Shadow | undefined, key: string) => void;
  label?: string;
}) {
  const kind = shadow && shadow.offsetX === 0 && shadow.offsetY === 0 ? "glow" : "shadow";
  return (
    <>
      <Toggle label={label} checked={!!shadow} onChange={(on) => onChange(on ? DROP_SHADOW : undefined, "shadow")} />
      {shadow && (
        <div className="grid grid-cols-3 gap-2">
          <SelectField
            className="col-span-3"
            label="Style"
            value={kind}
            options={[
              { value: "shadow", label: "Drop shadow" },
              { value: "glow", label: "Glow (no offset)" },
            ]}
            onChange={(v) => onChange(v === "glow" ? GLOW : DROP_SHADOW, "shadow.kind")}
          />
          <ColorField
            className="col-span-3"
            label={kind === "glow" ? "Glow color" : "Shadow color"}
            value={shadow.color}
            onChange={(color) => onChange({ ...shadow, color }, "shadow.color")}
          />
          <NumberField
            label="Blur"
            value={shadow.blur}
            min={LIMITS.shadowBlur.min}
            max={LIMITS.shadowBlur.max}
            onChange={(blur) => onChange({ ...shadow, blur }, "shadow.blur")}
          />
          <NumberField label="X" value={shadow.offsetX} onChange={(offsetX) => onChange({ ...shadow, offsetX }, "shadow.x")} />
          <NumberField label="Y" value={shadow.offsetY} onChange={(offsetY) => onChange({ ...shadow, offsetY }, "shadow.y")} />
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Gradient                                                             */
/* ------------------------------------------------------------------ */

type FillMode = "solid" | "linear" | "radial";

/** Fill mode select (solid / linear / radial) and, for gradients, angle and 2–3 stops. */
export function GradientFields({
  fill,
  gradient,
  onChange,
}: {
  fill: string;
  gradient: Gradient | undefined;
  onChange: (gradient: Gradient | undefined, key: string) => void;
}) {
  const mode: FillMode = gradient ? gradient.type : "solid";
  const startColor = fill && fill !== "transparent" ? fill : "#000000";
  const setMode = (next: FillMode) => {
    if (next === "solid") return onChange(undefined, "gradient");
    const stops = gradient?.stops ?? [
      { offset: 0, color: next === "radial" ? "rgba(0,0,0,0)" : startColor },
      { offset: 1, color: next === "radial" ? "rgba(0,0,0,0.8)" : "rgba(0,0,0,0)" },
    ];
    onChange(next === "linear" ? { type: "linear", angle: gradient?.angle ?? 90, stops } : { type: "radial", stops }, "gradient");
  };

  return (
    <>
      <SelectField
        label="Fill type"
        value={mode}
        options={[
          { value: "solid", label: "Solid color" },
          { value: "linear", label: "Linear gradient" },
          { value: "radial", label: "Radial gradient" },
        ]}
        onChange={setMode}
      />
      {gradient && (
        <div className="space-y-3">
          {gradient.type === "linear" && (
            <NumberField
              label="Angle (90° = top to bottom)"
              value={gradient.angle ?? 90}
              min={-360}
              max={360}
              suffix="°"
              onChange={(angle) => onChange({ ...gradient, angle }, "gradient.angle")}
            />
          )}
          {gradient.stops.map((stop, i) => (
            <div key={i} className="grid grid-cols-[1fr_4.5rem_auto] items-end gap-2">
              <ColorField
                label={i === 0 ? "Start color" : i === gradient.stops.length - 1 ? "End color" : "Middle color"}
                value={stop.color}
                onChange={(color) =>
                  onChange(
                    { ...gradient, stops: gradient.stops.map((s, j) => (j === i ? { ...s, color } : s)) },
                    `gradient.stop${i}.color`,
                  )
                }
              />
              <NumberField
                label="At"
                suffix="%"
                min={0}
                max={100}
                value={Math.round(stop.offset * 100)}
                onChange={(pct) =>
                  onChange(
                    { ...gradient, stops: gradient.stops.map((s, j) => (j === i ? { ...s, offset: pct / 100 } : s)) },
                    `gradient.stop${i}.offset`,
                  )
                }
              />
              <IconButton
                label={`Remove ${i === 0 ? "start" : i === gradient.stops.length - 1 ? "end" : "middle"} color`}
                disabled={gradient.stops.length <= 2}
                onClick={() => onChange({ ...gradient, stops: gradient.stops.filter((_, j) => j !== i) }, "gradient.stops")}
              />
            </div>
          ))}
          {gradient.stops.length < 3 && (
            <AddRowButton
              label="Add middle color"
              onClick={() => {
                const sorted = [...gradient.stops].sort((a, b) => a.offset - b.offset);
                const mid = { offset: 0.5, color: sorted[0]?.color ?? "#000000" };
                onChange({ ...gradient, stops: [sorted[0], mid, ...sorted.slice(1)] }, "gradient.stops");
              }}
            />
          )}
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Text highlights                                                      */
/* ------------------------------------------------------------------ */

const HIGHLIGHT_COLORS = ["#ef4444", "#facc15", "#22c55e", "#38bdf8"];

/** Rows of "word or phrase → color". */
export function HighlightsEditor({
  highlights,
  onChange,
}: {
  highlights: TextHighlight[];
  onChange: (highlights: TextHighlight[] | undefined, key: string) => void;
}) {
  const baseId = useId();
  const update = (i: number, patch: Partial<TextHighlight>, key: string) =>
    onChange(
      highlights.map((h, j) => (j === i ? { ...h, ...patch } : h)),
      key,
    );
  return (
    <div className="space-y-2">
      {highlights.map((h, i) => (
        <div key={i} className="grid grid-cols-[1fr_auto_auto] items-center gap-2">
          <label htmlFor={`${baseId}-${i}`} className="sr-only">
            Word {i + 1}
          </label>
          <Input
            id={`${baseId}-${i}`}
            value={h.text}
            placeholder="Word or phrase"
            spellCheck={false}
            onChange={(event) => update(i, { text: event.target.value }, `highlight${i}.text`)}
            className="min-w-0"
          />
          <Input
            type="color"
            aria-label={`Color for ${h.text || `word ${i + 1}`}`}
            value={/^#[0-9a-f]{6}$/i.test(h.fill) ? h.fill : "#ef4444"}
            onChange={(event) => update(i, { fill: event.target.value }, `highlight${i}.fill`)}
            className="h-9 w-11 shrink-0 cursor-pointer p-1"
          />
          <IconButton
            label={`Remove ${h.text || `word ${i + 1}`}`}
            onClick={() => {
              const next = highlights.filter((_, j) => j !== i);
              onChange(next.length ? next : undefined, "highlights");
            }}
          />
        </div>
      ))}
      <AddRowButton
        label="Add colored word"
        onClick={() =>
          onChange(
            [...highlights, { text: "", fill: HIGHLIGHT_COLORS[highlights.length % HIGHLIGHT_COLORS.length] }],
            "highlights",
          )
        }
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Small shared bits                                                    */
/* ------------------------------------------------------------------ */

export function IconButton({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="w-8 text-slate-400 hover:text-slate-100 disabled:opacity-30"
    >
      <X className="size-4" aria-hidden="true" />
    </Button>
  );
}

export function AddRowButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="ghost" size="sm" onClick={onClick} className="-ml-2 text-accent">
      <Plus className="size-3.5" aria-hidden="true" />
      {label}
    </Button>
  );
}
