# Hono Handle

**Declarative UI, imperative updates.**

A small, hook-free component runtime for Hono JSX with server rendering and hydration. State lives in a closure, the render function runs on update, and you call `handle.update()` when the UI should change.

SSR is the default. Hono serves the initial HTML; the browser hydrates it.

```tsx
// server.tsx
import { Hono } from "hono";
import { renderToString } from "hono-handle/server";
import { App } from "./app.js";

const app = new Hono();
app.get("/", async (c) =>
  c.html(`<!doctype html>
    <div id="app">${await renderToString(<App />)}</div>
    <script type="module" src="/client.tsx"></script>`),
);

// client.tsx
import { createRoot } from "hono-handle";
import { App } from "./app.js";

const container = document.getElementById("app")!;
const root = createRoot(container);
root.render(<App />);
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

Context is keyed by the provider component's identity, like Remix 3.

```tsx
import type { Child } from "hono/jsx";

type ThemeValue = "light" | "dark";
type ThemeProps = { value: ThemeValue; children?: Child };

const Theme: Component<ThemeProps, ThemeValue> = (handle) => {
  return () => {
    handle.context.set(handle.props.value);
    return handle.props.children;
  };
};

const Label: Component = (handle) => {
  return () => <span>{handle.context.get(Theme) ?? "light"}</span>;
};
```

`handle.context.set(value)` sets the provider's value. `handle.context.get(Theme)` reads the nearest ancestor `Theme` instance; without one it returns `undefined`. `set()` does not schedule a render—call `handle.update()` when descendants should see the new value.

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

`render()` caches one root per container. The first `createRoot().render()` hydrates existing server markup, or mounts into an empty container. `createRoot()` returns a `Root` with `render()` and `unmount()`.

## Server rendering and hydration

```tsx
// server
import { renderToString } from "hono-handle/server";
const html = await renderToString(<App />);

// client
import { createRoot } from "hono-handle";
const root = createRoot(document.getElementById("app")!);
root.render(<App />);
```

`renderToString()` is async and renders setup components once and emits hydration markers. `handle.update()` throws and `handle.queueTask()` is a no-op during server rendering. The first `createRoot().render()` hydrates existing server markup, attaches listeners, and restores component state without recreating the DOM.

For streaming, `renderToStream()` returns a `ReadableStream<Uint8Array>`. The current implementation emits one HTML chunk, but the API is ready for chunked output.

## Client-only islands

If you are mounting into an empty container instead of hydrating server markup, use `render()` or `createRoot()`.

```tsx
import { render } from "hono-handle";
const root = render(<Widget />, container);
root.unmount();
```

This is an escape hatch for widgets and client-only screens. The default application shape is SSR + `createRoot().render()`.

## Limits

- `renderToString()` is a single pass and `renderToStream()` currently emits one chunk. There is no Suspense or async render result.
- Own renderer: Hono hook components, `hono/jsx/dom` intrinsic wrappers, `ErrorBoundary`, and `Suspense` are not supported.
- Every function component must return a render function; `(props) => JSX` components are not supported.
- Setup components are synchronous.
- `update()` is component-level, not fine-grained like signals.

## Examples

[`examples/ramen`](./examples/ramen) is an SSR + hydration Ramen API CRUD app that runs on Cloudflare Workers.

[`examples/spa`](./examples/spa) is a client-only Todo SPA with Hono RPC and no SSR or hydration.

```sh
npm run example:ramen
# App + API: http://localhost:5173

npm run example:spa
# App + API: http://localhost:5174
```

`cf dev` runs Vite and the Worker in workerd together: Hono renders the SSR page and serves the API, while Vite serves the client modules with HMR. Arguments after `--` are forwarded to Vite:

```sh
npm --workspace hono-handle-example-ramen run dev -- --host 0.0.0.0
```

To check the production build locally:

```sh
npm run example:ramen:build
npm run example:ramen:start
# App + API: http://localhost:4173
```

The SPA example also has a production build:

```sh
npm run example:spa:build
npm run example:spa:start
# SPA + API: http://localhost:4173
```

To deploy either Worker, sign in to Cloudflare once, then deploy:

```sh
npx cf auth login
npm run example:ramen:deploy
npm run example:spa:deploy
```

## Development

```sh
npm test              # browser tests
npm run test:oracles  # oracle tests
npm run check
npm run build
```

## License

MIT
