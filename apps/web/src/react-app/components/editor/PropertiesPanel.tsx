import { useId, type Ref } from "react";
import { AlignCenter, AlignLeft, AlignRight, RotateCcw } from "lucide-react";
import {
  FONT_FAMILIES,
  LIMITS,
  normalizeAngle,
  type ImageFit,
  type ImageLayer,
  type Layer,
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
};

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
            </Section>

            {layer.type === "text" && (
              <TextSection layer={layer} onChange={onChange} textInputRef={textInputRef} />
            )}
            {(layer.type === "rect" || layer.type === "ellipse") && (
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
        <ColorField label="Fill" value={layer.fill} onChange={(fill) => set("fill")({ fill })} />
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

function ShapeSection({ layer, onChange }: SectionProps<ShapeLayer>) {
  const set = (key: string) => (patch: Partial<ShapeLayer>) =>
    onChange(patch as Partial<Layer>, { coalesceKey: key });
  return (
    <Section title="Shape">
      <ColorField label="Fill" value={layer.fill} onChange={(fill) => set("fill")({ fill })} />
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
  );
}

const FIT_OPTIONS: { value: ImageFit; label: string }[] = [
  { value: "cover", label: "Cover (crop to fill)" },
  { value: "contain", label: "Contain (show all)" },
  { value: "stretch", label: "Stretch" },
];

function ImageSection({ layer, onChange }: SectionProps<ImageLayer>) {
  const set = (key: string) => (patch: Partial<ImageLayer>) =>
    onChange(patch as Partial<Layer>, { coalesceKey: key });
  const filter = layer.filter ?? {};
  const crop = layer.crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const filtered =
    (filter.brightness ?? 1) !== 1 || (filter.contrast ?? 1) !== 1 || (filter.saturation ?? 1) !== 1;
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
          label="Reference overlay"
          description="Shown while editing, left out of the export."
          checked={layer.role === "reference"}
          onChange={(on) => onChange({ role: on ? "reference" : undefined } as Partial<Layer>)}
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
      className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-slate-400 hover:bg-slate-800 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
    >
      <RotateCcw className="h-3 w-3" aria-hidden="true" />
      {label}
    </button>
  );
}
