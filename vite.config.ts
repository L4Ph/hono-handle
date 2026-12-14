import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: ["src/index.ts", "src/server.ts", "src/jsx-runtime.ts", "src/jsx-dev-runtime.ts"],
    deps: {
      // tsdown <0.23 compatibility: resolve external dependency subpaths.
      // Remove to preserve subpath imports as written (the new default).
      // https://tsdown.dev/options/dependencies#deps-resolvedepsubpath
      resolveDepSubpath: true,
    },
    dts: true,
    exports: true,
  },
  lint: {
    options: {
      typeAware: true,
      typeCheck: true,
    },
    overrides: [
      {
        files: ["examples/**", "browser/**", "tests/**", "oracles/**"],
        rules: {
          "typescript/no-floating-promises": "off",
        },
      },
    ],
  },
  fmt: {},
});
