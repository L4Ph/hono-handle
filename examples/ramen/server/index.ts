import { existsSync, readFileSync } from "node:fs";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createRamenApp } from "./app.js";
import { renderApp, renderAppStream } from "./render.js";
import type { Shop } from "./store.js";

const RAMEN_API = "https://ramen-api.dev/shops";
const FALLBACK_SHOPS: Shop[] = [
  { id: "yoshimuraya", name: "吉村家", prefecture: "神奈川県", photos: [] },
  { id: "sugitaya", name: "杉田家", prefecture: "神奈川県", photos: [] },
  {
    id: "hayashida",
    name: "らぁ麺 はやし田 新宿本店",
    prefecture: "東京都",
    photos: [],
  },
];

type ManifestEntry = {
  file: string;
  css?: string[];
  isEntry?: boolean;
};

const normalizeShop = (shop: Shop): Shop => ({
  id: String(shop.id),
  name: String(shop.name ?? ""),
  prefecture: String(shop.prefecture ?? ""),
  photos: Array.isArray(shop.photos) ? shop.photos : [],
});

const fetchPage = async (page: number): Promise<Shop[]> => {
  const response = await fetch(`${RAMEN_API}?perPage=100&page=${page}`);
  if (!response.ok) {
    throw new Error(`Ramen API returned ${response.status}`);
  }
  const data = (await response.json()) as { shops?: Shop[] };
  return Array.isArray(data.shops) ? data.shops.map(normalizeShop) : [];
};

const loadSeed = async (): Promise<Shop[]> => {
  try {
    const [first, second] = await Promise.all([fetchPage(1), fetchPage(2)]);
    const shops = [...first, ...second];
    if (shops.length === 0) {
      throw new Error("Ramen API returned no shops");
    }
    console.log(`Seeded ${shops.length} shops from Ramen API`);
    return shops;
  } catch (error) {
    console.warn("Ramen API is unavailable, using the fallback seed.", error);
    return structuredClone(FALLBACK_SHOPS);
  }
};

const readManifest = (): ManifestEntry | undefined => {
  const path = "./dist/.vite/manifest.json";
  if (!existsSync(path)) {
    return undefined;
  }
  const manifest = JSON.parse(readFileSync(path, "utf8")) as Record<string, ManifestEntry>;
  return manifest["src/main.tsx"] ?? Object.values(manifest).find((entry) => entry.isEntry);
};

const pageHead = (entry: ManifestEntry | undefined, dev: boolean, initialShops: Shop[]): string => {
  const serialized = JSON.stringify(initialShops).replace(/</g, "\\u003c");
  const styles = dev ? [] : (entry?.css ?? []);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link
      rel="icon"
      href="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22%3E%3Ctext y=%22.9em%22 font-size=%2290%22%3E🍜%3C/text%3E%3C/svg%3E"
    />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="description" content="A Ramen API CRUD example built with hono-handle." />
    <title>Ramen CRUD — hono-handle</title>
    ${styles.map((href) => `<link rel="stylesheet" href="/${href}" />`).join("\n    ")}
  </head>
  <body>
    <script>window.__INITIAL_SHOPS__ = ${serialized};</script>
    <div id="app">`;
};

const pageTail = (entry: ManifestEntry | undefined, dev: boolean): string => {
  const client = dev ? "http://localhost:5173/src/main.tsx" : entry ? `/${entry.file}` : undefined;
  return `</div>
    ${client ? `<script type="module" src="${client}"></script>` : ""}
  </body>
</html>`;
};

const page = (
  body: string,
  entry: ManifestEntry | undefined,
  dev: boolean,
  initialShops: Shop[],
): string => `${pageHead(entry, dev, initialShops)}${body}${pageTail(entry, dev)}`;

const streamPage = (
  entry: ManifestEntry | undefined,
  dev: boolean,
  initialShops: Shop[],
): ReadableStream<Uint8Array> => {
  const body = renderAppStream(initialShops);
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(encoder.encode(pageHead(entry, dev, initialShops)));
      const reader = body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        controller.enqueue(value);
      }
      controller.enqueue(encoder.encode(pageTail(entry, dev)));
      controller.close();
    },
  });
};

const seed = await loadSeed();
const app = createRamenApp(seed);

const dev = process.env.RAMEN_DEV === "1";
const entry = readManifest();
if (!dev && !entry) {
  throw new Error("Client manifest not found. Run `npm run example:ramen:build` first.");
}
app.get("/favicon.ico", (c) => c.body(null, 204));
app.get("/", async (c) => c.html(page(await renderApp(seed), entry, dev, seed)));
app.get("/stream", (c) =>
  c.body(streamPage(entry, dev, seed), 200, {
    "content-type": "text/html; charset=utf-8",
  }),
);

if (!dev && existsSync("./dist")) {
  app.use("/*", serveStatic({ root: "./dist" }));
  app.get("*", serveStatic({ path: "./dist/index.html" }));
}

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port }, (info) => {
  console.log(`Ramen app listening on http://localhost:${info.port}`);
});
