import { defineConfig } from "vite-plus";

export default defineConfig({
  server: {
    port: 5174,
    proxy: {
      "/api": "http://localhost:8788",
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
