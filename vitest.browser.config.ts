import { preview } from "@vitest/browser-preview";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["browser/**/*.browser.test.tsx"],
    browser: {
      enabled: true,
      provider: preview(),
      instances: [{ browser: "chromium" }],
    },
  },
});
