import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [
    react(),
    // Keep bindings local-first so `pnpm dev` works without Cloudflare auth.
    // Local R2 + D1 are emulated by workerd; AI falls back when unreachable.
    // For live AI Gateway calls locally: set CLOUDFLARE_API_TOKEN and
    // `"ai": { "binding": "AI", "remote": true }` in wrangler.jsonc.
    // Asset ingest falls back to in-memory storage if R2/D1 error.
    cloudflare({ remoteBindings: false }),
    tailwindcss(),
  ],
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
