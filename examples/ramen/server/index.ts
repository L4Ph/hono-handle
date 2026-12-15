import { Hono } from "hono";
import { createRamenApp } from "./app.js";
import { page, streamPage } from "./page.js";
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

const normalizeShop = (shop: Shop): Shop => ({
  id: String(shop.id),
  name: String(shop.name ?? ""),
  prefecture: String(shop.prefecture ?? ""),
  photos: Array.isArray(shop.photos) ? shop.photos : [],
});

const fetchPage = async (pageNumber: number): Promise<Shop[]> => {
  const response = await fetch(`${RAMEN_API}?perPage=100&page=${pageNumber}`);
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

const createApp = async (): Promise<Hono> => {
  const seed = await loadSeed();
  const app = createRamenApp(seed);

  app.get("/favicon.ico", (c) => c.body(null, 204));
  app.get("/", async (c) => c.html(page(await renderApp(seed), seed)));
  app.get("/stream", (c) =>
    c.body(streamPage(renderAppStream(seed), seed), 200, {
      "content-type": "text/html; charset=utf-8",
    }),
  );

  return app;
};

// Lazy so a cold start does not block on the Ramen API. The store is in memory,
// so each isolate starts from the seed.
let appPromise: Promise<Hono> | undefined;
const getApp = (): Promise<Hono> => (appPromise ??= createApp());

export default {
  async fetch(request: Request): Promise<Response> {
    const app = await getApp();
    return app.fetch(request);
  },
};
