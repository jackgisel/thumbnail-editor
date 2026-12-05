import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [
    react(),
    // Keep bindings local-first so `pnpm dev` works without Cloudflare auth.
    // Set CLOUDFLARE_API_TOKEN and flip remoteBindings when wiring real AI Gateway.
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
