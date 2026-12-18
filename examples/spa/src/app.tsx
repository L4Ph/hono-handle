/** @jsxImportSource hono-handle */
import type { Component } from "hono-handle";
import { api } from "./api.js";
import type { Todo } from "./api.js";

const inputValue = (event: Event): string => (event.target as HTMLInputElement).value;

type TodoItemProps = {
  todo: Todo;
  onToggle: (todo: Todo) => void;
  onDelete: (todo: Todo) => void;
};

const TodoItem: Component<TodoItemProps> = (handle) => {
  return () => {
    const { todo, onToggle, onDelete } = handle.props;
    return (
      <li class={`todo${todo.done ? " todo--done" : ""}`}>
        <label class="todo__label">
          <input
            type="checkbox"
            checked={todo.done}
            onChange={() => onToggle(todo)}
            aria-label={`Mark ${todo.title} as ${todo.done ? "active" : "done"}`}
          />
          <span>{todo.title}</span>
        </label>
        <button
          type="button"
          class="todo__delete"
          onClick={() => onDelete(todo)}
          aria-label={`Delete ${todo.title}`}
        >
          ×
        </button>
      </li>
    );
  };
};

export const App: Component = (handle) => {
  let todos: Todo[] = [];
  let loading = true;
  let error = "";
  let title = "";
  let busy = false;
  let request: AbortController | null = null;
  let loadVersion = 0;
  const inputId = `todo-input-${handle.id}`;

  const focusInput = (): void => {
    handle.queueTask(() => {
      document.getElementById(inputId)?.focus();
    });
  };

  const load = async (): Promise<void> => {
    request?.abort();
    const controller = new AbortController();
    request = controller;
    const version = ++loadVersion;
    loading = true;
    error = "";
    handle.update();

    try {
      const next = await api.list(controller.signal);
      if (version !== loadVersion) {
        return;
      }
      todos = next;
    } catch (cause) {
      if (!controller.signal.aborted) {
        error = cause instanceof Error ? cause.message : "Could not load todos";
      }
    } finally {
      if (version === loadVersion) {
        loading = false;
        handle.update();
      }
    }
  };

  const add = async (): Promise<void> => {
    const nextTitle = title.trim();
    if (!nextTitle || busy) {
      return;
    }
    busy = true;
    error = "";
    handle.update();
    try {
      const todo = await api.create(nextTitle);
      todos = [todo, ...todos];
      title = "";
      focusInput();
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "Could not add the todo";
    } finally {
      busy = false;
      handle.update();
    }
  };

  const toggle = async (todo: Todo): Promise<void> => {
    error = "";
    try {
      const next = await api.update(todo.id, { done: !todo.done });
      todos = todos.map((item) => (item.id === next.id ? next : item));
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "Could not update the todo";
    }
    handle.update();
  };

  const remove = async (todo: Todo): Promise<void> => {
    error = "";
    try {
      await api.remove(todo.id);
      todos = todos.filter((item) => item.id !== todo.id);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "Could not delete the todo";
    }
    handle.update();
  };

  const reset = async (): Promise<void> => {
    busy = true;
    error = "";
    handle.update();
    try {
      todos = await api.reset();
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "Could not reset todos";
    } finally {
      busy = false;
      handle.update();
    }
  };

  handle.signal.addEventListener("abort", () => request?.abort());
  handle.queueTask((signal) => {
    if (!signal.aborted) {
      void load();
    }
  });
  focusInput();

  return () => {
    const remaining = todos.filter((todo) => !todo.done).length;

    return (
      <main class="app">
        <header class="hero">
          <p class="eyebrow">hono-handle / client-only</p>
          <h1>Todos</h1>
          <p class="lede">
            A SPA with no SSR and no hydration. The browser mounts the app, then{" "}
            <code>handle.update()</code> drives every change.
          </p>
        </header>

        <section class="panel">
          <form
            class="add"
            onSubmit={(event) => {
              event.preventDefault();
              void add();
            }}
          >
            <label class="sr-only" for={inputId}>
              New todo
            </label>
            <input
              id={inputId}
              type="text"
              value={title}
              placeholder="What needs doing?"
              autocomplete="off"
              onInput={(event) => {
                title = inputValue(event);
                handle.update();
              }}
            />
            <button type="submit" class="button button--primary" disabled={busy || !title.trim()}>
              {busy ? "Adding…" : "Add"}
            </button>
          </form>

          {error && (
            <p class="error" role="alert">
              {error}
            </p>
          )}

          {loading ? (
            <div class="empty">
              <span aria-hidden="true">…</span>
              <p>Loading todos</p>
            </div>
          ) : todos.length === 0 ? (
            <div class="empty">
              <span aria-hidden="true">✓</span>
              <p>All clear. Add a todo to get started.</p>
            </div>
          ) : (
            <ul class="list">
              {todos.map((todo) => (
                <TodoItem key={todo.id} todo={todo} onToggle={toggle} onDelete={remove} />
              ))}
            </ul>
          )}

          <footer class="footer">
            <span>
              {remaining} remaining · {todos.length} total
            </span>
            <button
              type="button"
              class="button button--ghost"
              onClick={() => void reset()}
              disabled={busy}
            >
              Reset
            </button>
          </footer>
        </section>
      </main>
    );
  };
};
