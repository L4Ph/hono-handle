/** @jsxImportSource hono-handle */
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createRoot } from "hono-handle";
import type { Root } from "hono-handle";
import { App } from "../examples/spa/src/app.tsx";
import type { Todo } from "../examples/spa/src/api.ts";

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

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });

const setInput = (input: HTMLInputElement, value: string): void => {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

const seed: Todo[] = [
  { id: "one", title: "First todo", done: false },
  { id: "two", title: "Second todo", done: false },
  { id: "three", title: "Third todo", done: false },
];

const installFetch = (): (() => void) => {
  let todos = structuredClone(seed);
  let nextId = 0;
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url, window.location.origin);
    const method = request.method;

    if (url.pathname === "/api/todos" && method === "GET") {
      return json({ todos });
    }
    if (url.pathname === "/api/todos" && method === "POST") {
      const body = (await request.json()) as { title: string };
      const todo = { id: `new-${++nextId}`, title: body.title, done: false };
      todos = [todo, ...todos];
      return json({ todo }, 201);
    }
    if (url.pathname === "/api/todos/reset" && method === "POST") {
      todos = structuredClone(seed);
      nextId = 0;
      return json({ todos });
    }
    const match = /^\/api\/todos\/(.+)$/.exec(url.pathname);
    if (match) {
      const id = decodeURIComponent(match[1]);
      if (method === "PATCH") {
        const patch = (await request.json()) as Partial<Todo>;
        const current = todos.find((todo) => todo.id === id);
        if (!current) {
          return json({ error: "not found" }, 404);
        }
        const todo = { ...current, ...patch };
        todos = todos.map((item) => (item.id === id ? todo : item));
        return json({ todo });
      }
      if (method === "DELETE") {
        todos = todos.filter((todo) => todo.id !== id);
        return json({ ok: true });
      }
    }
    return json({ error: "not found" }, 404);
  };
  return () => {
    globalThis.fetch = original;
  };
};

describe("Todo SPA example", () => {
  let cleanupFetch: (() => void) | undefined;
  let container: HTMLElement;
  let root: Root | undefined;

  beforeEach(() => {
    cleanupFetch = installFetch();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    root.render(<App />);
  });

  afterEach(() => {
    root?.unmount();
    container.remove();
    cleanupFetch?.();
  });

  test("mounts without SSR and supports add, toggle, delete, and reset", async () => {
    const items = () => [...container.querySelectorAll(".todo")] as HTMLElement[];
    await waitFor(() => items().length === 3);

    const input = container.querySelector(".add input") as HTMLInputElement;
    const addButton = container.querySelector(".add button") as HTMLButtonElement;
    setInput(input, "Write the SPA test");
    await waitFor(() => !addButton.disabled);
    addButton.click();

    const added = await waitFor(() =>
      items().find((item) => item.textContent?.includes("Write the SPA test")),
    );
    expect(items()).toHaveLength(4);

    const checkbox = added.querySelector("input[type=checkbox]") as HTMLInputElement;
    checkbox.click();
    await waitFor(() => added.classList.contains("todo--done"));

    (added.querySelector(".todo__delete") as HTMLButtonElement).click();
    await waitFor(() => items().length === 3);

    (container.querySelector(".footer .button") as HTMLButtonElement).click();
    await waitFor(() => items().length === 3);
    expect(container.querySelectorAll(".todo--done")).toHaveLength(0);
  });
});
