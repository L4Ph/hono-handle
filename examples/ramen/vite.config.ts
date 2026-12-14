import { defineConfig } from "vite-plus";

export default defineConfig({
  server: {
    port: 5173,
    cors: true,
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    manifest: true,
  },
});
