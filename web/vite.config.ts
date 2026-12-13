import { defineConfig } from "vite";

// Relative base so the built site works from any folder or sub-path (GitHub Pages, Netlify, a zip).
export default defineConfig({
  base: "./",
  build: { outDir: "dist", assetsInlineLimit: 0, chunkSizeWarningLimit: 600 },
  test: { environment: "node" },
} as any);
