import { defineConfig } from "cf/config";
import * as entrypoint from "./server/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "hono-handle-todos",
    compatibilityDate: "2026-11-19",
    entrypoint,
    assets: {
      // The client is a static SPA; only /api/* reaches the Hono worker.
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
  },
});
