import { useId, type Ref } from "react";
import { AlignCenter, AlignLeft, AlignRight, RotateCcw } from "lucide-react";
import {
  BLEND_MODES,
  FONT_FAMILIES,
  LIMITS,
  POLYGON_PRESET_LABELS,
  POLYGON_PRESETS,
  normalizeAngle,
  polygonPresetPoints,
  type BlendMode,
  type ImageFit,
  type ImageLayer,
  type ImageMask,
  type ImageTint,
  type Layer,
  type PolygonLayer,
  type PolygonPreset,
  type ShapeLayer,
  type TextLayer,
} from "@thumbnail-editor/editor-core";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  ColorField,
  Field,
  NumberField,
  Section,
  SelectField,
  SliderField,
  Toggle,
} from "./fields";
import { GradientFields, HighlightsEditor, ShadowFields } from "./effect-fields";

export type PatchOptions = { coalesceKey?: string };

type Props = {
  layer: Layer | null;
  background: string;
  onChangeBackground: (value: string) => void;
  /** Field edits pass a coalesceKey so a burst of edits is one undo step. */
  onChange: (patch: Partial<Layer>, options?: PatchOptions) => void;
  textInputRef?: Ref<HTMLTextAreaElement>;
};

const TYPE_LABEL: Record<Layer["type"], string> = {
  text: "Text",
  rect: "Rectangle",
  ellipse: "Ellipse",
  image: "Image",
  polygon: "Polygon",
};

const BLEND_LABELS: Record<BlendMode, string> = {
  normal: "Normal",
  multiply: "Multiply (darken)",
  screen: "Screen (lighten, glows)",
  overlay: "Overlay",
  darken: "Darken",
  lighten: "Lighten",
  "color-dodge": "Color dodge",
  "color-burn": "Color burn",
  "hard-light": "Hard light",
  "soft-light": "Soft light",
  difference: "Difference",
  color: "Color",
  luminosity: "Luminosity",
};
const BLEND_OPTIONS = BLEND_MODES.map((m) => ({ value: m, label: BLEND_LABELS[m] }));

export function PropertiesPanel({
  layer,
  background,
  onChangeBackground,
  onChange,
  textInputRef,
}: Props) {
  const nameId = useId();
  // Every edit coalesces per field; a different field starts a new step.
  const set = <K extends string>(key: K) => (patch: Partial<Layer>) =>
    onChange(patch, { coalesceKey: key });

  return (
    <aside
      aria-label="Properties"
      className="flex w-72 shrink-0 flex-col border-l border-slate-800 bg-[color:var(--color-panel)]/80"
    >
      <div className="flex items-baseline justify-between px-4 py-3">
        <h2 className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400">
          Properties
        </h2>
        {layer && <span className="text-xs text-slate-500">{TYPE_LABEL[layer.type]}</span>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!layer ? (
          <>
            <Section title="Canvas">
              <ColorField label="Background" value={background} onChange={onChangeBackground} />
            </Section>
            <p className="px-4 pb-4 text-sm text-slate-500">
              Select a layer to edit it.
            </p>
          </>
        ) : (
          <div key={layer.id}>
            <Section title="Layer">
              <Field label="Name" htmlFor={nameId}>
                <Input
                  id={nameId}
                  value={layer.name}
                  onChange={(event) => set("name")({ name: event.target.value })}
                />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <NumberField label="X" value={layer.x} onChange={(x) => set("x")({ x })} />
                <NumberField label="Y" value={layer.y} onChange={(y) => set("y")({ y })} />
                <NumberField
                  label="Width"
                  value={layer.width}
                  min={LIMITS.size.min}
                  max={LIMITS.size.max}
                  onChange={(width) => set("width")({ width })}
                />
                <NumberField
                  label="Height"
                  value={layer.height}
                  min={LIMITS.size.min}
                  max={LIMITS.size.max}
                  onChange={(height) => set("height")({ height })}
                />
                <NumberField
                  label="Rotation"
                  value={layer.rotation}
                  min={-360}
                  max={360}
                  suffix="°"
                  onChange={(r) => set("rotation")({ rotation: normalizeAngle(r) })}
                />
                <NumberField
                  label="Opacity"
                  value={Math.round(layer.opacity * 100)}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(pct) => set("opacity")({ opacity: pct / 100 })}
                />
              </div>
              <SelectField
                label="Blend mode"
                value={layer.blendMode ?? "normal"}
                options={BLEND_OPTIONS}
                onChange={(mode) => onChange({ blendMode: mode === "normal" ? undefined : mode })}
              />
            </Section>

            {layer.type === "text" && (
              <TextSection layer={layer} onChange={onChange} textInputRef={textInputRef} />
            )}
            {(layer.type === "rect" || layer.type === "ellipse" || layer.type === "polygon") && (
              <ShapeSection layer={layer} onChange={onChange} />
            )}
            {layer.type === "image" && <ImageSection layer={layer} onChange={onChange} />}
          </div>
        )}
      </div>
    </aside>
  );
}

type SectionProps<L extends Layer> = {
  layer: L;
  onChange: (patch: Partial<Layer>, options?: PatchOptions) => void;
};

const WEIGHTS = [
  { value: "300", label: "Light" },
  { value: "400", label: "Regular" },
  { value: "500", label: "Medium" },
  { value: "600", label: "Semibold" },
  { value: "700", label: "Bold" },
  { value: "800", label: "Extra bold" },
  { value: "900", label: "Black" },
];

function TextSection({
  layer,
  onChange,
  textInputRef,
}: SectionProps<TextLayer> & { textInputRef?: Ref<HTMLTextAreaElement> }) {
  const textId = useId();
  const set = (key: string) => (patch: Partial<TextLayer>) =>
    onChange(patch as Partial<Layer>, { coalesceKey: key });
  const shadow = layer.shadow;
  const bg = layer.background;
  const weightOptions = WEIGHTS.some((w) => Number(w.value) === layer.fontWeight)
    ? WEIGHTS
    : [...WEIGHTS, { value: String(layer.fontWeight), label: String(layer.fontWeight) }];

  return (
    <>
      <Section title="Text">
        <Field label="Content" htmlFor={textId}>
          <textarea
            id={textId}
            ref={textInputRef}
            rows={3}
            value={layer.text}
            onChange={(event) => set("text")({ text: event.target.value })}
            className="block w-full resize-y rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/50"
          />
        </Field>
        <SelectField
          label="Font"
          value={layer.fontFamily}
          options={(FONT_FAMILIES as readonly string[]).map((f) => ({ value: f, label: f }))}
          onChange={(fontFamily) => onChange({ fontFamily } as Partial<Layer>)}
        />
        <div className="grid grid-cols-2 gap-2">
          <NumberField
            label="Size"
            value={layer.fontSize}
            min={LIMITS.fontSize.min}
            max={LIMITS.fontSize.max}
            onChange={(fontSize) => set("fontSize")({ fontSize })}
          />
          <SelectField
            label="Weight"
            value={String(layer.fontWeight)}
            options={weightOptions}
            onChange={(w) => onChange({ fontWeight: Number(w) } as Partial<Layer>)}
          />
          <NumberField
            label="Line height"
            value={layer.lineHeight ?? 1.2}
            min={LIMITS.lineHeight.min}
            max={LIMITS.lineHeight.max}
            step={0.05}
            precision={2}
            onChange={(lineHeight) => set("lineHeight")({ lineHeight })}
          />
          <div className="space-y-1.5">
            <Label id={`${textId}-align`}>Align</Label>
            <div
              role="group"
              aria-labelledby={`${textId}-align`}
              className="flex h-9 rounded-md border border-slate-700 bg-slate-950 p-0.5"
            >
              {(
                [
                  ["left", AlignLeft, "Align left"],
                  ["center", AlignCenter, "Align center"],
                  ["right", AlignRight, "Align right"],
                ] as const
              ).map(([value, Icon, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-label={label}
                  aria-pressed={layer.align === value}
                  title={label}
                  onClick={() => onChange({ align: value } as Partial<Layer>)}
                  className={cn(
                    "grid flex-1 place-items-center rounded text-slate-400 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60",
                    layer.align === value && "bg-slate-700 text-slate-50",
                  )}
                >
                  <Icon className="h-4 w-4" />
                </button>
              ))}
            </div>
          </div>
        </div>
        <NumberField
          label="Letter spacing"
          value={layer.letterSpacing ?? 0}
          min={LIMITS.letterSpacing.min}
          max={LIMITS.letterSpacing.max}
          suffix="px"
          onChange={(letterSpacing) =>
            set("letterSpacing")({ letterSpacing: letterSpacing === 0 ? undefined : letterSpacing })
          }
        />
        <ColorField label="Fill" value={layer.fill} onChange={(fill) => set("fill")({ fill })} />
        <Toggle
          label="Shrink to fit box"
          checked={!!layer.autoFit}
          onChange={(on) => onChange({ autoFit: on ? true : undefined } as Partial<Layer>)}
        />
      </Section>

      <Section title="Colored words">
        <HighlightsEditor
          highlights={layer.highlights ?? []}
          onChange={(highlights, key) => set(key)({ highlights })}
        />
      </Section>

      <Section title="Outline">
        <div className="grid grid-cols-[1fr_5.5rem] gap-2">
          <ColorField
            label="Color"
            value={layer.stroke ?? "#000000"}
            onChange={(stroke) =>
              set("stroke")({
                stroke,
                // Picking a color with no width would look like nothing happened.
                strokeWidth: layer.strokeWidth ? layer.strokeWidth : 8,
              })
            }
          />
          <NumberField
            label="Width"
            value={layer.strokeWidth ?? 0}
            min={LIMITS.strokeWidth.min}
            max={LIMITS.strokeWidth.max}
            onChange={(strokeWidth) =>
              set("strokeWidth")({ strokeWidth, stroke: layer.stroke ?? "#000000" })
            }
          />
        </div>
      </Section>

      <Section title="Effects">
        <Toggle
          label="Drop shadow"
          checked={!!shadow}
          onChange={(on) =>
            onChange({
              shadow: on ? { color: "rgba(0,0,0,0.6)", blur: 16, offsetX: 0, offsetY: 6 } : undefined,
            } as Partial<Layer>)
          }
        />
        {shadow && (
          <div className="grid grid-cols-3 gap-2">
            <ColorField
              className="col-span-3"
              label="Shadow color"
              value={shadow.color}
              onChange={(color) => set("shadow.color")({ shadow: { ...shadow, color } })}
            />
            <NumberField
              label="Blur"
              value={shadow.blur}
              min={LIMITS.shadowBlur.min}
              max={LIMITS.shadowBlur.max}
              onChange={(blur) => set("shadow.blur")({ shadow: { ...shadow, blur } })}
            />
            <NumberField
              label="X"
              value={shadow.offsetX}
              onChange={(offsetX) => set("shadow.x")({ shadow: { ...shadow, offsetX } })}
            />
            <NumberField
              label="Y"
              value={shadow.offsetY}
              onChange={(offsetY) => set("shadow.y")({ shadow: { ...shadow, offsetY } })}
            />
          </div>
        )}
        <Toggle
          label="Background pill"
          checked={!!bg}
          onChange={(on) =>
            onChange({
              background: on ? { fill: "#000000", padding: 16, radius: 12 } : undefined,
            } as Partial<Layer>)
          }
        />
        {bg && (
          <div className="grid grid-cols-2 gap-2">
            <ColorField
              className="col-span-2"
              label="Pill color"
              value={bg.fill}
              onChange={(fill) => set("bg.fill")({ background: { ...bg, fill } })}
            />
            <NumberField
              label="Padding"
              value={bg.padding}
              min={LIMITS.padding.min}
              max={LIMITS.padding.max}
              onChange={(padding) => set("bg.padding")({ background: { ...bg, padding } })}
            />
            <NumberField
              label="Radius"
              value={bg.radius}
              min={LIMITS.radius.min}
              max={LIMITS.radius.max}
              onChange={(radius) => set("bg.radius")({ background: { ...bg, radius } })}
            />
          </div>
        )}
      </Section>
    </>
  );
}

function presetOf(points: [number, number][]): PolygonPreset | "custom" {
  const key = JSON.stringify(points);
  const match = (Object.keys(POLYGON_PRESETS) as PolygonPreset[]).find(
    (p) => JSON.stringify(POLYGON_PRESETS[p]) === key,
  );
  return match ?? "custom";
}

function ShapeSection({ layer, onChange }: SectionProps<ShapeLayer | PolygonLayer>) {
  const set = (key: string) => (patch: Partial<ShapeLayer | PolygonLayer>) =>
    onChange(patch as Partial<Layer>, { coalesceKey: key });
  const preset = layer.type === "polygon" ? presetOf(layer.points) : null;
  return (
    <>
      <Section title="Shape">
        {layer.type === "polygon" && preset && (
          <SelectField
            label="Shape"
            value={preset}
            options={[
              ...(Object.keys(POLYGON_PRESET_LABELS) as PolygonPreset[]).map((p) => ({
                value: p as PolygonPreset | "custom",
                label: POLYGON_PRESET_LABELS[p],
              })),
              ...(preset === "custom" ? [{ value: "custom" as const, label: "Custom points" }] : []),
            ]}
            onChange={(p) => {
              if (p !== "custom") onChange({ points: polygonPresetPoints(p) } as Partial<Layer>);
            }}
          />
        )}
        <GradientFields
          fill={layer.fill}
          gradient={layer.gradient}
          onChange={(gradient, key) => set(key)({ gradient })}
        />
        {!layer.gradient && (
          <ColorField label="Fill" value={layer.fill} onChange={(fill) => set("fill")({ fill })} />
        )}
        <div className="grid grid-cols-[1fr_5.5rem] gap-2">
          <ColorField
            label="Stroke"
            value={layer.stroke}
            onChange={(stroke) =>
              set("stroke")({ stroke, strokeWidth: layer.strokeWidth || 4 })
            }
          />
          <NumberField
            label="Width"
            value={layer.strokeWidth}
            min={LIMITS.strokeWidth.min}
            max={LIMITS.strokeWidth.max}
            onChange={(strokeWidth) => set("strokeWidth")({ strokeWidth })}
          />
        </div>
        {layer.type === "rect" && (
          <NumberField
            label="Corner radius"
            value={layer.radius ?? 0}
            min={LIMITS.radius.min}
            max={LIMITS.radius.max}
            onChange={(radius) => set("radius")({ radius })}
          />
        )}
      </Section>
      <Section title="Effects">
        <ShadowFields shadow={layer.shadow} onChange={(shadow, key) => set(key)({ shadow })} />
      </Section>
    </>
  );
}

const FIT_OPTIONS: { value: ImageFit; label: string }[] = [
  { value: "cover", label: "Cover (crop to fill)" },
  { value: "contain", label: "Contain (show all)" },
  { value: "stretch", label: "Stretch" },
];

type MaskChoice = "none" | "ellipse" | "rect" | "slant";
const SLANT_POINTS: [number, number][] = [
  [0, 0],
  [1, 0],
  [0.8, 1],
  [0, 1],
];

function ImageSection({ layer, onChange }: SectionProps<ImageLayer>) {
  const set = (key: string) => (patch: Partial<ImageLayer>) =>
    onChange(patch as Partial<Layer>, { coalesceKey: key });
  const filter = layer.filter ?? {};
  const crop = layer.crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const filtered =
    (filter.brightness ?? 1) !== 1 ||
    (filter.contrast ?? 1) !== 1 ||
    (filter.saturation ?? 1) !== 1 ||
    (filter.grayscale ?? 0) !== 0 ||
    (filter.blur ?? 0) !== 0 ||
    (filter.hueRotate ?? 0) !== 0;
  const cropped = !!layer.crop;
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const setCrop = (key: keyof typeof crop, percent: number) => {
    const next = { ...crop, [key]: percent / 100 };
    next.width = Math.min(next.width, 1 - next.x);
    next.height = Math.min(next.height, 1 - next.y);
    next.width = Math.max(next.width, 0.01);
    next.height = Math.max(next.height, 0.01);
    set(`crop.${key}`)({ crop: next });
  };

  const tint = layer.tint;
  const setTint = (patch: Partial<ImageTint>, key: string) => set(key)({ tint: tint ? { ...tint, ...patch } : undefined });
  const mask = layer.mask;
  const maskChoice: MaskChoice = !mask ? "none" : mask.shape === "polygon" ? "slant" : mask.shape;
  const setMask = (patch: Partial<ImageMask>, key: string) => set(key)({ mask: mask ? { ...mask, ...patch } : undefined });
  const outline = layer.outline;

  return (
    <>
      <Section title="Image">
        <SelectField
          label="Fit"
          value={layer.fit ?? "stretch"}
          options={FIT_OPTIONS}
          onChange={(fit) => onChange({ fit } as Partial<Layer>)}
        />
        <Toggle
          label="Flip horizontally"
          checked={!!layer.flipX}
          onChange={(on) => onChange({ flipX: on ? true : undefined } as Partial<Layer>)}
        />
        <Toggle
          label="Reference overlay"
          description="Shown while editing, left out of the export."
          checked={layer.role === "reference"}
          onChange={(on) => onChange({ role: on ? "reference" : undefined } as Partial<Layer>)}
        />
      </Section>

      <Section
        title="Cutout"
        action={
          outline || layer.shadow ? (
            <ResetButton
              label="Reset cutout"
              onClick={() => onChange({ outline: undefined, shadow: undefined } as Partial<Layer>)}
            />
          ) : null
        }
      >
        <Toggle
          label="Sticker outline"
          checked={!!outline}
          onChange={(on) =>
            onChange({ outline: on ? { color: "#ffffff", width: 12 } : undefined } as Partial<Layer>)
          }
        />
        {outline && (
          <div className="grid grid-cols-[1fr_5.5rem] gap-2">
            <ColorField
              label="Outline color"
              value={outline.color}
              onChange={(color) => set("outline.color")({ outline: { ...outline, color } })}
            />
            <NumberField
              label="Width"
              value={outline.width}
              min={LIMITS.outline.min}
              max={LIMITS.outline.max}
              onChange={(width) => set("outline.width")({ outline: { ...outline, width } })}
            />
          </div>
        )}
        <ShadowFields shadow={layer.shadow} onChange={(shadow, key) => set(key)({ shadow })} />
      </Section>

      <Section
        title="Color"
        action={
          tint || layer.vignette ? (
            <ResetButton
              label="Reset color"
              onClick={() => onChange({ tint: undefined, vignette: undefined } as Partial<Layer>)}
            />
          ) : null
        }
      >
        <SelectField
          label="Color treatment"
          value={tint?.mode ?? "none"}
          options={[
            { value: "none", label: "None" },
            { value: "tint", label: "Tint (wash of one color)" },
            { value: "duotone", label: "Duotone (two-color poster)" },
          ]}
          onChange={(mode) =>
            onChange({
              tint:
                mode === "none"
                  ? undefined
                  : mode === "duotone"
                    ? { mode, color: tint?.color ?? "#ff2a2a", shadowColor: tint?.shadowColor ?? "#140000", amount: tint?.amount ?? 1 }
                    : { mode, color: tint?.color ?? "#ef4444", amount: tint?.amount ?? 0.5 },
            } as Partial<Layer>)
          }
        />
        {tint && (
          <>
            <ColorField
              label={tint.mode === "duotone" ? "Highlight color" : "Tint color"}
              value={tint.color}
              onChange={(color) => setTint({ color }, "tint.color")}
            />
            {tint.mode === "duotone" && (
              <ColorField
                label="Shadow color"
                value={tint.shadowColor ?? "#000000"}
                onChange={(shadowColor) => setTint({ shadowColor }, "tint.shadowColor")}
              />
            )}
            <SliderField
              label="Strength"
              value={tint.amount}
              min={0}
              max={1}
              step={0.01}
              format={pct}
              onChange={(amount) => setTint({ amount }, "tint.amount")}
            />
          </>
        )}
        <SliderField
          label="Vignette"
          value={layer.vignette ?? 0}
          min={0}
          max={1}
          step={0.01}
          format={pct}
          onChange={(vignette) => set("vignette")({ vignette: vignette === 0 ? undefined : vignette })}
        />
      </Section>

      <Section
        title="Adjust"
        action={
          filtered ? (
            <ResetButton label="Reset adjustments" onClick={() => onChange({ filter: undefined } as Partial<Layer>)} />
          ) : null
        }
      >
        <SliderField
          label="Brightness"
          value={filter.brightness ?? 1}
          min={0}
          max={2}
          step={0.01}
          format={pct}
          onChange={(brightness) => set("filter.brightness")({ filter: { ...filter, brightness } })}
        />
        <SliderField
          label="Contrast"
          value={filter.contrast ?? 1}
          min={0}
          max={2}
          step={0.01}
          format={pct}
          onChange={(contrast) => set("filter.contrast")({ filter: { ...filter, contrast } })}
        />
        <SliderField
          label="Saturation"
          value={filter.saturation ?? 1}
          min={0}
          max={3}
          step={0.01}
          format={pct}
          onChange={(saturation) => set("filter.saturation")({ filter: { ...filter, saturation } })}
        />
        <SliderField
          label="Black and white"
          value={filter.grayscale ?? 0}
          min={0}
          max={1}
          step={0.01}
          format={pct}
          onChange={(grayscale) => set("filter.grayscale")({ filter: { ...filter, grayscale } })}
        />
        <SliderField
          label="Blur"
          value={filter.blur ?? 0}
          min={0}
          max={40}
          step={0.5}
          format={(v) => `${v} px`}
          onChange={(blur) => set("filter.blur")({ filter: { ...filter, blur } })}
        />
        <SliderField
          label="Hue shift"
          value={filter.hueRotate ?? 0}
          min={LIMITS.hue.min}
          max={LIMITS.hue.max}
          step={1}
          format={(v) => `${v}°`}
          onChange={(hueRotate) => set("filter.hueRotate")({ filter: { ...filter, hueRotate } })}
        />
      </Section>

      <Section title="Mask">
        <SelectField
          label="Shape"
          value={maskChoice}
          options={[
            { value: "none", label: "None" },
            { value: "ellipse", label: "Circle / ellipse" },
            { value: "rect", label: "Rounded rectangle" },
            { value: "slant", label: "Slanted edge (split panel)" },
          ]}
          onChange={(choice) => {
            const keep = { feather: mask?.feather, stroke: mask?.stroke };
            const next: ImageMask | undefined =
              choice === "none"
                ? undefined
                : choice === "slant"
                  ? { shape: "polygon", points: mask?.points ?? SLANT_POINTS, ...keep }
                  : choice === "rect"
                    ? { shape: "rect", radius: mask?.radius ?? 24, ...keep }
                    : { shape: "ellipse", ...keep };
            if (next) {
              if (next.feather === undefined) delete next.feather;
              if (next.stroke === undefined) delete next.stroke;
            }
            onChange({ mask: next } as Partial<Layer>);
          }}
        />
        {mask && (
          <>
            <div className="grid grid-cols-2 gap-2">
              {mask.shape === "rect" && (
                <NumberField
                  label="Corner radius"
                  value={mask.radius ?? 0}
                  min={LIMITS.radius.min}
                  max={LIMITS.radius.max}
                  onChange={(radius) => setMask({ radius }, "mask.radius")}
                />
              )}
              <NumberField
                label="Soft edge"
                value={mask.feather ?? 0}
                min={LIMITS.feather.min}
                max={LIMITS.feather.max}
                suffix="px"
                onChange={(feather) => setMask({ feather: feather || undefined }, "mask.feather")}
              />
            </div>
            <Toggle
              label="Ring around the edge"
              checked={!!mask.stroke}
              onChange={(on) =>
                setMask({ stroke: on ? { color: "#ffffff", width: 8 } : undefined }, "mask.stroke")
              }
            />
            {mask.stroke && (
              <div className="grid grid-cols-[1fr_5.5rem] gap-2">
                <ColorField
                  label="Ring color"
                  value={mask.stroke.color}
                  onChange={(color) => setMask({ stroke: { ...mask.stroke!, color } }, "mask.stroke.color")}
                />
                <NumberField
                  label="Width"
                  value={mask.stroke.width}
                  min={LIMITS.strokeWidth.min}
                  max={LIMITS.strokeWidth.max}
                  onChange={(width) => setMask({ stroke: { ...mask.stroke!, width } }, "mask.stroke.width")}
                />
              </div>
            )}
          </>
        )}
      </Section>

      <Section
        title="Crop"
        action={
          cropped ? (
            <ResetButton label="Reset crop" onClick={() => onChange({ crop: undefined } as Partial<Layer>)} />
          ) : null
        }
      >
        <div className="grid grid-cols-2 gap-2">
          <NumberField label="Left" suffix="%" min={0} max={99} value={crop.x * 100} onChange={(v) => setCrop("x", v)} />
          <NumberField label="Top" suffix="%" min={0} max={99} value={crop.y * 100} onChange={(v) => setCrop("y", v)} />
          <NumberField label="Width" suffix="%" min={1} max={100} value={crop.width * 100} onChange={(v) => setCrop("width", v)} />
          <NumberField label="Height" suffix="%" min={1} max={100} value={crop.height * 100} onChange={(v) => setCrop("height", v)} />
        </div>
      </Section>
    </>
  );
}

function ResetButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-6 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-slate-400 hover:bg-slate-800 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
    >
      <RotateCcw className="h-3 w-3" aria-hidden="true" />
      {label}
    </button>
  );
}
