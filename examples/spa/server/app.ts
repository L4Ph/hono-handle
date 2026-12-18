import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { createTodoStore } from "./store.js";
import type { Todo } from "./store.js";

const createTodoSchema = z.object({
  title: z.string().trim().min(1),
});

const updateTodoSchema = z.object({
  title: z.string().trim().min(1).optional(),
  done: z.boolean().optional(),
});

export const createTodoApp = (initial?: Todo[]) => {
  const store = createTodoStore(initial);

  return new Hono()
    .get("/api/todos", (c) => c.json({ todos: store.list() }))
    .post("/api/todos", zValidator("json", createTodoSchema), (c) => {
      const { title } = c.req.valid("json");
      return c.json({ todo: store.create(title) }, 201);
    })
    .patch("/api/todos/:id", zValidator("json", updateTodoSchema), (c) => {
      const { id } = c.req.param();
      const todo = store.update(id, c.req.valid("json"));
      return todo ? c.json({ todo }) : c.json({ error: "not found" }, 404);
    })
    .delete("/api/todos/:id", (c) => {
      return store.remove(c.req.param("id"))
        ? c.json({ ok: true })
        : c.json({ error: "not found" }, 404);
    })
    .post("/api/todos/reset", (c) => c.json({ todos: store.reset() }))
    .all("/api/*", (c) => c.json({ error: "not found" }, 404));
};

export type AppType = ReturnType<typeof createTodoApp>;
