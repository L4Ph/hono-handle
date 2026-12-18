import { hc } from "hono/client";
import type { AppType } from "../server/app.js";
import type { Todo } from "../server/store.js";

export type { Todo };

const client = hc<AppType>("/");

type JsonResponse = { json(): Promise<unknown> };

const readError = async (response: JsonResponse): Promise<string> => {
  try {
    const data = (await response.json()) as { error?: unknown };
    return typeof data.error === "string" ? data.error : "Request failed";
  } catch {
    return "Request failed";
  }
};

export const api = {
  async list(signal?: AbortSignal): Promise<Todo[]> {
    const response = await client.api.todos.$get({}, { init: { signal } });
    if (!response.ok) {
      throw new Error(await readError(response));
    }
    const data = await response.json();
    return data.todos;
  },
  async create(title: string): Promise<Todo> {
    const response = await client.api.todos.$post({ json: { title } });
    if (!response.ok) {
      throw new Error(await readError(response));
    }
    const data = await response.json();
    return data.todo;
  },
  async update(id: string, patch: { title?: string; done?: boolean }): Promise<Todo> {
    const response = await client.api.todos[":id"].$patch({
      param: { id },
      json: patch,
    });
    if (!response.ok) {
      throw new Error(await readError(response));
    }
    const data = await response.json();
    return data.todo;
  },
  async remove(id: string): Promise<void> {
    const response = await client.api.todos[":id"].$delete({ param: { id } });
    if (!response.ok) {
      throw new Error(await readError(response));
    }
  },
  async reset(): Promise<Todo[]> {
    const response = await client.api.todos.reset.$post();
    if (!response.ok) {
      throw new Error(await readError(response));
    }
    const data = await response.json();
    return data.todos;
  },
};
