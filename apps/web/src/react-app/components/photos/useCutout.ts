import { useCallback, useState } from "react";
import { api, errorMessage, type Photo } from "@/lib/api";
import type { CutoutProgress } from "@/lib/background-removal";

export type CutoutState =
  | { phase: "idle" }
  | { phase: "running"; label: string; fraction: number | null }
  | { phase: "error"; message: string };

function describe(p: CutoutProgress): { label: string; fraction: number | null } {
  if (p.stage === "download") {
    if (p.total > 0) {
      const mb = (n: number) => (n / 1048576).toFixed(0);
      return { label: `Downloading the model, ${mb(p.loaded)} of ${mb(p.total)} MB`, fraction: p.loaded / p.total };
    }
    return { label: "Loading the model…", fraction: null };
  }
  if (p.stage === "inference") return { label: "Finding the subject…", fraction: null };
  return { label: "Building the full-size cutout…", fraction: null };
}

/**
 * Removes a photo's background in the browser and stores the PNG on the
 * server. The model library is imported on first use only.
 */
export function useCutout(onDone: (photo: Photo) => void) {
  const [state, setState] = useState<CutoutState>({ phase: "idle" });

  const run = useCallback(
    async (photo: Photo) => {
      setState({ phase: "running", label: "Loading the image…", fraction: null });
      try {
        const [{ removeBackground }, original] = await Promise.all([
          import("@/lib/background-removal"),
          fetch(photo.url, { credentials: "same-origin" }).then((r) => {
            if (!r.ok) throw new Error(`Couldn't load the photo (HTTP ${r.status})`);
            return r.blob();
          }),
        ]);
        const result = await removeBackground(original, {
          onProgress: (p) => setState({ phase: "running", ...describe(p) }),
        });
        if (!result.box) throw new Error("No subject was found in this photo.");
        setState({ phase: "running", label: "Saving the cutout…", fraction: null });
        const next = await api.photos.putCutout(photo.id, result.png, result.box);
        setState({ phase: "idle" });
        onDone(next);
      } catch (err) {
        setState({ phase: "error", message: errorMessage(err) });
      }
    },
    [onDone],
  );

  return { state, run, reset: () => setState({ phase: "idle" }) };
}
