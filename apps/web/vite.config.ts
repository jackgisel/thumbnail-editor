import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";

/**
 * onnxruntime-web (pulled in by transformers.js for in-browser background removal) references its
 * 27 MB wasm via `new URL(..., import.meta.url)`, so Vite copies it into dist. It is never fetched:
 * transformers.js points ORT's `wasmPaths` at jsDelivr. Dropping it keeps every static asset under
 * Cloudflare's 25 MiB per-file limit.
 */
function dropOrtWasm(): Plugin {
  return {
    name: "drop-ort-wasm",
    apply: "build",
    generateBundle(_options, bundle) {
      for (const name of Object.keys(bundle)) {
        if (/ort-wasm[^/]*\.wasm$/.test(name)) delete bundle[name];
      }
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    // D1/R2/Queues stay local; bindings marked `"remote": true` in wrangler.jsonc
    // (only AI, which has no local simulator) call Cloudflare. Needs `wrangler login`.
    cloudflare({ remoteBindings: true }),
    tailwindcss(),
    dropOrtWasm(),
  ],
  worker: {
    plugins: () => [dropOrtWasm()],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src/react-app"),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
