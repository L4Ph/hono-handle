/** @jsxImportSource hono-handle */
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { hydrate, render } from "hono-handle";
import { App } from "../examples/ramen/src/app.tsx";
import type { Shop } from "../examples/ramen/src/api.ts";
import { renderToString } from "hono-handle/server";

const seed: Shop[] = [
  {
    id: "alpha",
    name: "Alpha Ramen",
    prefecture: "Tokyo",
    photos: [],
  },
  {
    id: "beta",
    name: "Beta Ramen",
    prefecture: "Kanagawa",
    photos: [
      {
        name: "beta.jpg",
        url: "https://example.com/beta.jpg",
        width: 800,
        height: 600,
        authorId: "tester",
      },
    ],
  },
];

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });

const summarize = (shop: Shop): Shop => structuredClone(shop);

const installFetch = (): (() => void) => {
  let shops = structuredClone(seed);
  let nextId = 0;
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url, window.location.origin);
    const method = request.method;
    const path = url.pathname;

    if (path === "/api/shops" && method === "GET") {
      const query = (url.searchParams.get("q") ?? "").trim().toLowerCase();
      const filtered = query
        ? shops.filter(
            (shop) =>
              shop.name.toLowerCase().includes(query) ||
              shop.prefecture.toLowerCase().includes(query),
          )
        : shops;
      return json({ shops: filtered.map(summarize), total: shops.length });
    }

    if (path === "/api/shops" && method === "POST") {
      const body = (await request.json()) as {
        name: string;
        prefecture: string;
        photoUrl?: string;
      };
      const shop: Shop = {
        id: `created-${++nextId}`,
        name: body.name,
        prefecture: body.prefecture,
        photos: body.photoUrl
          ? [
              {
                name: "custom",
                url: body.photoUrl,
                width: 800,
                height: 600,
              },
            ]
          : [],
      };
      shops = [shop, ...shops];
      return json({ shop: summarize(shop) }, 201);
    }

    const match = /^\/api\/shops\/(.+)$/.exec(path);
    if (match) {
      const id = decodeURIComponent(match[1]);
      if (method === "PATCH") {
        const body = (await request.json()) as {
          name: string;
          prefecture: string;
          photoUrl?: string;
        };
        const current = shops.find((shop) => shop.id === id);
        if (!current) {
          return json({ error: "not found" }, 404);
        }
        const shop: Shop = {
          ...current,
          name: body.name,
          prefecture: body.prefecture,
          photos: body.photoUrl
            ? [
                {
                  name: "custom",
                  url: body.photoUrl,
                  width: 800,
                  height: 600,
                },
              ]
            : [],
        };
        shops = shops.map((candidate) => (candidate.id === id ? shop : candidate));
        return json({ shop: summarize(shop) });
      }
      if (method === "DELETE") {
        shops = shops.filter((shop) => shop.id !== id);
        return json({ ok: true });
      }
    }

    if (path === "/api/shops/reset" && method === "POST") {
      shops = structuredClone(seed);
      return json({ shops: shops.map(summarize) });
    }

    return json({ error: "not found" }, 404);
  };
  return () => {
    globalThis.fetch = original;
  };
};

const waitFor = async <T,>(
  read: () => T | null | undefined | false,
  timeout = 4000,
): Promise<T> => {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const value = read();
    if (value) {
      return value;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("waitFor timed out");
};

const setInput = (input: HTMLInputElement, value: string): void => {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

describe("Ramen CRUD example", () => {
  let cleanupFetch: (() => void) | undefined;
  let container: HTMLElement;
  let root: ReturnType<typeof render> | undefined;
  const originalConfirm = window.confirm;

  beforeEach(() => {
    cleanupFetch = installFetch();
    window.confirm = () => true;
    container = document.createElement("div");
    document.body.append(container);
    root = render(<App />, container);
  });

  afterEach(() => {
    root?.unmount();
    container.remove();
    cleanupFetch?.();
    window.confirm = originalConfirm;
  });

  test("loads shops, creates, edits, deletes, and searches", async () => {
    const cards = () => [...container.querySelectorAll(".shop-card")] as HTMLElement[];
    await waitFor(() => cards().length === 2);
    expect(container.textContent).toContain("Alpha Ramen");
    expect(container.textContent).toContain("Beta Ramen");

    (container.querySelector(".toolbar__actions .button--primary") as HTMLButtonElement).click();
    const form = await waitFor(
      () => container.querySelector(".shop-form") as HTMLFormElement | null,
    );
    const inputs = [...form.querySelectorAll("input")] as HTMLInputElement[];
    setInput(inputs[0], "Gamma Ramen");
    setInput(inputs[1], "Osaka");
    form.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
    await waitFor(() => !container.querySelector(".shop-form"));
    const created = await waitFor(() =>
      cards().find((card) => card.textContent?.includes("Gamma Ramen")),
    );
    expect(created.textContent).toContain("Osaka");

    const edit = [...created.querySelectorAll("button")].find(
      (button) => button.textContent === "Edit",
    ) as HTMLButtonElement;
    edit.click();
    const editForm = await waitFor(
      () => container.querySelector(".shop-form") as HTMLFormElement | null,
    );
    const editInputs = [...editForm.querySelectorAll("input")] as HTMLInputElement[];
    setInput(editInputs[0], "Gamma Ramen Updated");
    editForm.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
    await waitFor(() => !container.querySelector(".shop-form"));
    await waitFor(() => cards().find((card) => card.textContent?.includes("Gamma Ramen Updated")));

    const updated = cards().find((card) =>
      card.textContent?.includes("Gamma Ramen Updated"),
    ) as HTMLElement;
    const remove = [...updated.querySelectorAll("button")].find(
      (button) => button.textContent === "Delete",
    ) as HTMLButtonElement;
    remove.click();
    await waitFor(() => !cards().some((card) => card.textContent?.includes("Gamma Ramen Updated")));

    const search = container.querySelector(".search input") as HTMLInputElement;
    setInput(search, "alpha");
    await waitFor(() => cards().length === 1);
    expect(cards()[0].textContent).toContain("Alpha Ramen");
  });

  test("hydrates the server-rendered shell", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    container.innerHTML = renderToString(<App />);
    expect(container.querySelectorAll(".app")).toHaveLength(1);
    expect(container.textContent).toContain("Loading ramen");

    const root = hydrate(<App />, container);
    await waitFor(() => container.querySelectorAll(".shop-card").length === 2);
    expect(container.querySelectorAll(".app")).toHaveLength(1);
    expect(container.textContent).toContain("Alpha Ramen");
    (container.querySelector(".shop-card") as HTMLElement).click();
    await waitFor(() => container.querySelector(".detail"));
    root.unmount();
    container.remove();
  });
});
