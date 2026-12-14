import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite-plus";

const library = fileURLToPath(new URL("../../src/index.ts", import.meta.url));
const server = fileURLToPath(new URL("../../src/server.ts", import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: "hono-handle/server", replacement: server },
      { find: "hono-handle", replacement: library },
    ],
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:8787",
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
