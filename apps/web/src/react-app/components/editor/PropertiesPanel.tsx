import type { ReactNode } from "react";
import type { Layer } from "@thumbnail-editor/editor-core";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";

type Props = {
  layer: Layer | null;
  background: string;
  onChangeBackground: (value: string) => void;
  onChange: (patch: Partial<Layer>) => void;
};

export function PropertiesPanel({
  layer,
  background,
  onChangeBackground,
  onChange,
}: Props) {
  return (
    <aside className="flex w-72 flex-col border-l border-slate-800 bg-[color:var(--color-panel)]/80">
      <div className="px-4 py-3">
        <h2 className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400">
          Properties
        </h2>
      </div>
      <div className="space-y-4 px-4 pb-4">
        <Field label="Canvas fill">
          <div className="flex gap-2">
            <Input
              type="color"
              value={background}
              onChange={(event) => onChangeBackground(event.target.value)}
              className="h-9 w-12 cursor-pointer p-1"
            />
            <Input
              value={background}
              onChange={(event) => onChangeBackground(event.target.value)}
            />
          </div>
        </Field>

        <Separator />

        {!layer ? (
          <p className="text-sm text-slate-500">Select a layer to edit.</p>
        ) : (
          <>
            <Field label="Name">
              <Input
                value={layer.name}
                onChange={(event) => onChange({ name: event.target.value })}
              />
            </Field>

            <div className="grid grid-cols-2 gap-2">
              <Field label="X">
                <Input
                  type="number"
                  value={Math.round(layer.x)}
                  onChange={(event) =>
                    onChange({ x: Number(event.target.value) })
                  }
                />
              </Field>
              <Field label="Y">
                <Input
                  type="number"
                  value={Math.round(layer.y)}
                  onChange={(event) =>
                    onChange({ y: Number(event.target.value) })
                  }
                />
              </Field>
              <Field label="W">
                <Input
                  type="number"
                  value={Math.round(layer.width)}
                  onChange={(event) =>
                    onChange({ width: Number(event.target.value) })
                  }
                />
              </Field>
              <Field label="H">
                <Input
                  type="number"
                  value={Math.round(layer.height)}
                  onChange={(event) =>
                    onChange({ height: Number(event.target.value) })
                  }
                />
              </Field>
            </div>

            <Field label="Opacity">
              <Input
                type="number"
                min={0}
                max={1}
                step={0.05}
                value={layer.opacity}
                onChange={(event) =>
                  onChange({ opacity: Number(event.target.value) })
                }
              />
            </Field>

            {layer.type === "text" && (
              <>
                <Field label="Text">
                  <Input
                    value={layer.text}
                    onChange={(event) => onChange({ text: event.target.value })}
                  />
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Size">
                    <Input
                      type="number"
                      value={layer.fontSize}
                      onChange={(event) =>
                        onChange({ fontSize: Number(event.target.value) })
                      }
                    />
                  </Field>
                  <Field label="Weight">
                    <Input
                      type="number"
                      value={layer.fontWeight}
                      onChange={(event) =>
                        onChange({ fontWeight: Number(event.target.value) })
                      }
                    />
                  </Field>
                </div>
                <Field label="Fill">
                  <div className="flex gap-2">
                    <Input
                      type="color"
                      value={toColorInput(layer.fill)}
                      onChange={(event) =>
                        onChange({ fill: event.target.value })
                      }
                      className="h-9 w-12 cursor-pointer p-1"
                    />
                    <Input
                      value={layer.fill}
                      onChange={(event) =>
                        onChange({ fill: event.target.value })
                      }
                    />
                  </div>
                </Field>
              </>
            )}

            {(layer.type === "rect" || layer.type === "ellipse") && (
              <Field label="Fill">
                <div className="flex gap-2">
                  <Input
                    type="color"
                    value={toColorInput(layer.fill)}
                    onChange={(event) => onChange({ fill: event.target.value })}
                    className="h-9 w-12 cursor-pointer p-1"
                  />
                  <Input
                    value={layer.fill}
                    onChange={(event) => onChange({ fill: event.target.value })}
                  />
                </div>
              </Field>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

function toColorInput(value: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#ffffff";
}
