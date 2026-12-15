import { defineConfig } from "cf/config";
import * as entrypoint from "./server/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "hono-handle-ramen",
    compatibilityDate: "2026-11-19",
    entrypoint,
    assets: {
      // The Worker renders the SSR routes; built client modules live under /assets.
      runWorkerFirst: ["/", "/stream", "/api/*"],
    },
  },
});
