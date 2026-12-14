# Hono Handle

**Declarative UI, imperative updates.**

A small, hook-free component runtime for Hono JSX with server rendering and hydration. State lives in a closure, the render function runs on update, and you call `handle.update()` when the UI should change.

```tsx
import { render } from "hono-handle";
import type { Component } from "hono-handle";

const Counter: Component<{ step: number }> = (handle) => {
  let count = 0;
  return () => (
    <button
      onClick={() => {
        count += handle.props.step;
        handle.update();
      }}
    >
      {count}
    </button>
  );
};

const root = render(<Counter step={1} />, document.getElementById("app")!);
root.unmount();
```

`hono-handle` does not use `hono/jsx/dom` or hooks. It has its own renderer and hydration runtime for Hono JSX nodes.

## Install

```sh
npm install hono-handle hono
```

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "hono-handle"
  }
}
```

## Components

Every function component is a setup component. Setup runs once per instance and returns a render function; the render function runs initially and after every update.

```tsx
const Clock: Component = (handle) => {
  let now = new Date();
  const timer = setInterval(() => {
    now = new Date();
    handle.update();
  }, 1000);
  handle.signal.addEventListener("abort", () => clearInterval(timer));
  return () => <time>{now.toLocaleTimeString()}</time>;
};
```

Use closure variables for state. Do not call Hono hooks inside a component. `handle.props` keeps a stable object identity; its values are refreshed before each render. `handle.id` is stable for `for`, `aria-controls`, etc. `handle.signal` aborts on removal; use it for timers, requests, and other teardown.

## `handle.update()`

```ts
handle.update(); // fire-and-forget
const signal = await handle.update(); // wait for commit
```

Returns `Promise<AbortSignal>`, like Remix 3. Multiple calls in one task batch into one render. The signal aborts on the next render or on removal.

Throws while rendering or before the initial commit. During setup it warns; the promise resolves after the initial commit. After unmount it resolves with an already-aborted signal.

## Context

```tsx
import { createHandleContext } from "hono-handle";

const Theme = createHandleContext("light");

const Label: Component = (handle) => {
  return () => <span>{handle.context.get(Theme)}</span>;
};
```

Provide with `handle.context.set(Theme, value)`. The nearest provider wins; without one, `get()` returns the default. `set()` does not schedule a render—call `handle.update()` when descendants should see the new value.

## Queued tasks

```ts
handle.queueTask((signal) => {
  // Runs after the next commit, with the committed DOM available.
});
```

The signal aborts on the next render or on removal. Tasks still queued at unmount run with an aborted signal.

## Roots

```tsx
import { createRoot, render, unmount } from "hono-handle";

const root = render(<App />, container); // returns Root
root.render(<App />); // reuse the root and component instances
root.unmount();

unmount(container); // unmount a root created by render()
```

`render()` caches one root per container and clears the container on the first render. `createRoot()` returns a `Root` with `render()` and `unmount()`.

## Server rendering and hydration

```tsx
// server
import { renderToString } from "hono-handle/server";
const html = renderToString(<App />);

// client
import { hydrate } from "hono-handle";
hydrate(<App />, document.getElementById("app")!);
```

`renderToString()` renders setup components once and emits hydration markers. `handle.update()` throws and `handle.queueTask()` is a no-op during server rendering. `hydrate()` reuses the server markup, attaches listeners, and restores component state without recreating the DOM.

## Limits

- `renderToString()` is a single synchronous pass. There is no streaming, Suspense, or async render result.
- Own renderer: Hono hook components, `hono/jsx/dom` intrinsic wrappers, `ErrorBoundary`, and `Suspense` are not supported.
- Every function component must return a render function; `(props) => JSX` components are not supported.
- Setup components are synchronous.
- `update()` is component-level, not fine-grained like signals.

## Example

[`examples/ramen`](./examples/ramen) is a Ramen API CRUD app.

```sh
npm run example:ramen
# SSR app + API: http://localhost:8787
# Vite client modules: http://localhost:5173
```

In production, `npm run example:ramen:build && npm run example:ramen:start` serves the hydrated SSR app and the API from one Hono process on port 8787.

## Development

```sh
npm test              # browser tests
npm run test:oracles  # oracle tests
npm run check
npm run build
```

## License

MIT
