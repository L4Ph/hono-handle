# Hono Handle

**Declarative UI, imperative updates.**

`hono-handle` adds setup components to [Hono JSX](https://hono.dev/docs/guides/jsx). State lives in a closure, the render function runs on every update, and you call `handle.update()` when the UI should change.

```tsx
import { render, setup } from "hono-handle";

const Counter = setup<{ step: number }>((handle) => {
  let count = 0;

  return () => (
    <button
      onClick={() => {
        count += handle.props.step;
        void handle.update();
      }}
    >
      {count}
    </button>
  );
});

const root = render(<Counter step={1} />, document.getElementById("app")!);
```

## Why?

Hono JSX already has hooks (`useState`, `useEffect`) and signals (`hono/jsx/signal`). Both keep component state in the runtime and decide when to re-render automatically.

`hono-handle` takes a different approach:

- **Setup runs once per component instance.** Expensive work, timers, and subscriptions are created once.
- **State is a plain variable.** No hook slots, no dependency tracking, no stores.
- **Updates are explicit.** Nothing re-renders until you call `handle.update()`.
- **Rendering stays declarative.** The render function returns JSX; the framework still owns the DOM.

It is the same idea as Remix 3's `handle.update()`, packaged for Hono JSX.

## Install

```sh
npm install hono-handle hono
```

`hono` is a peer dependency.

## Setup components

A setup component is a function created with `setup()`:

```tsx
const Clock = setup((handle) => {
  let now = new Date();

  const timer = setInterval(() => {
    now = new Date();
    void handle.update();
  }, 1000);

  handle.signal.addEventListener("abort", () => clearInterval(timer));

  return () => <time>{now.toLocaleTimeString()}</time>;
});
```

The outer function is the setup scope. It runs once per instance. The returned function is the render function. It runs on the initial render and after every update.

Do not call Hono hooks inside a setup component. Use closure variables for state.

## `handle.update()`

```ts
const signal = await handle.update();
```

`update()` schedules a render. The returned promise resolves with an `AbortSignal` after the update commits. The signal is aborted when the component renders again or is removed.

Multiple `update()` calls in the same task are batched by Hono into one render.

`update()` throws when:

- the component is rendering,
- it is called before the initial render commits,
- it is called during server rendering.

Calling it during setup logs a warning and resolves after the initial commit; the initial render already includes the setup changes.

After unmount, `update()` returns an already-aborted signal.

## `handle.props`

`handle.props` is a stable object. Its identity does not change between renders; its values are replaced before each render.

```tsx
const Greeting = setup<{ name: string }>((handle) => {
  return () => <p>Hello, {handle.props.name}</p>;
});
```

Read props inside the render function (or inside event handlers), not once in setup, when you want to follow changes.

## `handle.context`

Create a context key with `createHandleContext()`:

```tsx
import { createHandleContext } from "hono-handle";

const Theme = createHandleContext("light");
```

Provide a value with `handle.context.set()`:

```tsx
import type { Child } from "hono/jsx";

const ThemeProvider = setup<{ value: string; children?: Child }>((handle) => {
  return () => {
    handle.context.set(Theme, handle.props.value);
    return handle.props.children;
  };
});
```

Read it with `handle.context.get()`:

```tsx
const Label = setup((handle) => {
  return () => <span>{handle.context.get(Theme)}</span>;
});
```

The nearest provider wins. Without a provider, `get()` returns the default value.

`set()` does not schedule a render by itself. Call `handle.update()` when descendants should render with the new value. Values read from event handlers are the values from the last render.

Context uses Hono's context implementation under the hood, so it also works during server rendering and across async components.

## `handle.queueTask()`

```ts
handle.queueTask((signal) => {
  // Runs after the next commit.
  console.log(document.querySelector("#chart"));
});
```

Tasks run after the committed DOM is available. The task receives a signal that is aborted on the next render or when the component is removed.

- Tasks queued during setup or render run after that commit.
- Tasks queued from an event handler run after the next commit; call `handle.update()` if you need a commit.
- Tasks still queued when the component unmounts run with an aborted signal.
- `queueTask()` does nothing during server rendering.

## `handle.signal`

`handle.signal` is aborted when the component is removed. Use it for timers, listeners, and other setup-scope cleanup:

```tsx
const Clock = setup((handle) => {
  const timer = setInterval(() => {
    if (handle.signal.aborted) {
      clearInterval(timer);
      return;
    }
    void handle.update();
  }, 1000);

  return () => <span>{Date.now()}</span>;
});
```

## `handle.id`

`handle.id` is a stable id for the component instance, useful for `for`, `aria-controls`, and similar attributes.

## Server rendering

Use the server entry:

```tsx
import { renderToString } from "hono-handle/server";

const html = renderToString(<App />);
```

During server rendering:

- setup runs once,
- render runs once,
- `handle.update()` throws,
- `handle.queueTask()` does nothing,
- `handle.signal` is available but never aborted.

`renderToReadableStream()` is also exported. `withServerMode()` is available for custom server renderers.

## Roots

```tsx
import { createRoot, render, unmount } from "hono-handle";

const root = render(<App />, container);
root.render(<App />); // reuses the root and component instances

unmount(container); // unmount a root created by render()
```

`render()` is a convenience wrapper around `createRoot()` that caches one root per container. Repeated calls update the existing tree instead of remounting it.

Use these helpers rather than `hono/jsx/dom`'s `render()`. Hono's `render()` is a one-shot mount: calling it again rebuilds the tree and does not run the previous tree's cleanup.

## API

### `setup(setupFn)`

Returns a Hono JSX component. `setupFn` receives a `Handle` and returns a render function.

### `createHandleContext(defaultValue, name?)`

Creates a context key for `handle.context`.

### `render(children, container)`

Mounts or updates a tree. Returns a `Root`.

### `createRoot(container, options?)`

Creates a root. Returns a `Root` with `render()` and `unmount()`.

### `unmount(container)`

Unmounts a tree created by `render()`.

### `Handle<P>`

| Member            | Description                                                         |
| ----------------- | ------------------------------------------------------------------- |
| `id`              | Stable id for the instance.                                         |
| `props`           | Stable props object; values are refreshed before each render.       |
| `signal`          | Aborted when the component is removed.                              |
| `context`         | `set(context, value)` and `get(context)`.                           |
| `update()`        | Schedules a render and resolves with an `AbortSignal` after commit. |
| `queueTask(task)` | Runs `task(signal)` after the next commit.                          |

## Notes and limitations

- Setup components are synchronous. Do not return a promise from the render function.
- Hono's `hydrateRoot()` is currently equivalent to `createRoot().render()`; it does not reuse server HTML. If you server-render a tree and mount it on the client, setup runs again. Pass the initial state through props or serialize it yourself.
- Context values are keyed by `HandleContext` objects. Keep context keys at module scope.
- `handle.update()` is component-level. It re-renders the component and reconciles its children; it is not fine-grained like signals.
- If you use a DOM shim for server rendering, import `hono-handle/server` (or use `withServerMode()`) so `handle.update()` throws instead of taking the client path.

## Development

```sh
npm install
npm run test:run
npm run check
npm run build
```

## License

MIT
