/** Small validators for MCP tool arguments. Throw ToolInputError with a readable message. */
export class ToolInputError extends Error {}

export type Args = Record<string, unknown>;

export function optString(args: Args, key: string, max = 2000): string | undefined {
  const v = args[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "string") throw new ToolInputError(`${key} must be a string`);
  return v.slice(0, max);
}

export function reqString(args: Args, key: string, max = 2000): string {
  const v = optString(args, key, max);
  if (!v) throw new ToolInputError(`${key} is required`);
  return v;
}

export function optBool(args: Args, key: string): boolean | undefined {
  const v = args[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "boolean") throw new ToolInputError(`${key} must be a boolean`);
  return v;
}

export function optInt(args: Args, key: string, min: number, max: number): number | undefined {
  const v = args[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "number" || !Number.isFinite(v)) throw new ToolInputError(`${key} must be a number`);
  return Math.min(Math.max(Math.trunc(v), min), max);
}
