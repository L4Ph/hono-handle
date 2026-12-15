import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [cloudflare()],
  environments: {
    client: {
      build: {
        rollupOptions: {
          // The Worker renders the HTML shell, so the client build starts at
          // main.tsx instead of an index.html. Fixed names let the Worker
          // reference the emitted files without a manifest lookup.
          input: "src/main.tsx",
          output: {
            entryFileNames: "assets/client.js",
            chunkFileNames: "assets/[name].js",
            assetFileNames: "assets/[name][extname]",
          },
        },
      },
    },
  },
});
