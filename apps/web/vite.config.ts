import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [
    react(),
    // D1/R2/Queues stay local; bindings marked `"remote": true` in wrangler.jsonc
    // (only AI, which has no local simulator) call Cloudflare. Needs `wrangler login`.
    cloudflare({ remoteBindings: true }),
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
