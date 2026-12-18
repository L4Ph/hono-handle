export type Todo = {
  id: string;
  title: string;
  done: boolean;
};

export type TodoStore = {
  list(): Todo[];
  create(title: string): Todo;
  update(id: string, patch: { title?: string; done?: boolean }): Todo | undefined;
  remove(id: string): boolean;
  reset(): Todo[];
};

const seed = (): Todo[] => [
  { id: "welcome", title: "Try the SPA example", done: false },
  { id: "hono-handle", title: "Inspect the setup components", done: false },
  { id: "ssr", title: "Compare it with the Ramen SSR example", done: false },
];

export const createTodoStore = (initial: Todo[] = seed()): TodoStore => {
  let todos = structuredClone(initial);
  let nextId = 0;

  return {
    list() {
      return todos.map((todo) => ({ ...todo }));
    },
    create(title) {
      const todo = { id: `todo-${++nextId}`, title, done: false };
      todos = [todo, ...todos];
      return { ...todo };
    },
    update(id, patch) {
      const current = todos.find((todo) => todo.id === id);
      if (!current) {
        return undefined;
      }
      const next = { ...current, ...patch };
      todos = todos.map((todo) => (todo.id === id ? next : todo));
      return { ...next };
    },
    remove(id) {
      const before = todos.length;
      todos = todos.filter((todo) => todo.id !== id);
      return todos.length !== before;
    },
    reset() {
      todos = seed();
      nextId = 0;
      return this.list();
    },
  };
};
