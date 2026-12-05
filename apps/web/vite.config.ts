import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [
    react(),
    // Keep bindings local-first so `pnpm dev` works without Cloudflare auth.
    // For live AI Gateway calls locally: set CLOUDFLARE_API_TOKEN and
    // `"ai": { "binding": "AI", "remote": true }` in wrangler.jsonc.
    // Routes fall back to curated suggestions when AI is unreachable.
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
