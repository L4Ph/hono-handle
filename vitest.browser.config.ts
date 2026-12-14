import { preview } from "@vitest/browser-preview";
import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      {
        find: "hono-handle",
        replacement: fileURLToPath(new URL("./src/index.ts", import.meta.url)),
      },
    ],
  },
  test: {
    include: ["browser/**/*.browser.test.tsx"],
    browser: {
      enabled: true,
      provider: preview(),
      instances: [{ browser: "chromium" }],
    },
  },
});
