import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const apiPort = Number(process.env.PORT ?? 8787);

// One frontend for all apps. The Node backend (server/main.ts) owns /api.
export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env.WEB_PORT ?? 5173),
    strictPort: true,
    // ws: the apps' WebSockets live on the backend too.
    proxy: { "/api": { target: `http://127.0.0.1:${apiPort}`, ws: true } },
  },
  // No inlining: the audio worklets must be real files to load as modules.
  build: { outDir: "dist", assetsInlineLimit: 0 },
});
