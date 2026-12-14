import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["oracles/**/*.oracle.test.ts"],
    environment: "jsdom",
    setupFiles: ["tests/setup.ts"],
    isolate: true,
  },
});
