import { existsSync } from "node:fs";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createRamenApp } from "./app.js";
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

const seed = await loadSeed();
const app = createRamenApp(seed);

if (existsSync("./dist")) {
  app.use("/*", serveStatic({ root: "./dist" }));
  app.get("*", serveStatic({ path: "./dist/index.html" }));
}

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port }, (info) => {
  console.log(`Ramen API proxy listening on http://localhost:${info.port}`);
});
