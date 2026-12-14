import { Hono } from "hono";
import { createRamenStore } from "./store.js";
import type { Shop, ShopInput } from "./store.js";

const readInput = async (request: Request): Promise<ShopInput | null> => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return null;
  }
  if (typeof body !== "object" || body === null) {
    return null;
  }
  const raw = body as Record<string, unknown>;
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const prefecture = typeof raw.prefecture === "string" ? raw.prefecture.trim() : "";
  const photoUrl = typeof raw.photoUrl === "string" ? raw.photoUrl.trim() : undefined;
  if (!name || !prefecture) {
    return null;
  }
  return { name, prefecture, photoUrl };
};

export const createRamenApp = (seed: Shop[]): Hono => {
  const app = new Hono();
  const store = createRamenStore(seed);

  app.get("/api/shops", (c) =>
    c.json({
      shops: store.list(c.req.query("q")),
      total: store.list().length,
    }),
  );

  app.get("/api/shops/:id", (c) => {
    const shop = store.get(c.req.param("id"));
    if (!shop) {
      return c.json({ error: "Ramen shop not found" }, 404);
    }
    return c.json({ shop });
  });

  app.post("/api/shops", async (c) => {
    const input = await readInput(c.req.raw);
    if (!input) {
      return c.json({ error: "name and prefecture are required" }, 400);
    }
    return c.json({ shop: store.create(input) }, 201);
  });

  app.patch("/api/shops/:id", async (c) => {
    const input = await readInput(c.req.raw);
    if (!input) {
      return c.json({ error: "name and prefecture are required" }, 400);
    }
    const shop = store.update(c.req.param("id"), input);
    if (!shop) {
      return c.json({ error: "Ramen shop not found" }, 404);
    }
    return c.json({ shop });
  });

  app.delete("/api/shops/:id", (c) => {
    if (!store.remove(c.req.param("id"))) {
      return c.json({ error: "Ramen shop not found" }, 404);
    }
    return c.json({ ok: true });
  });

  app.post("/api/shops/reset", (c) => c.json({ shops: store.reset() }));

  app.get("/api/meta", (c) =>
    c.json({
      total: store.list().length,
      source: "https://ramen-api.dev",
      credit: "Powered by Ramen API",
    }),
  );

  app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));
  return app;
};
