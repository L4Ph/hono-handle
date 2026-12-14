# Hono Handle

**Declarative UI, imperative updates.**

`hono-handle` is a small, hook-free runtime for [Hono JSX](https://hono.dev/docs/guides/jsx). State lives in a closure, the render function runs on every update, and you call `handle.update()` when the UI should change.

```tsx
import { render, setup } from "hono-handle";

const Counter = setup<{ step: number }>((handle) => {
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
});

const root = render(<Counter step={1} />, document.getElementById("app")!);
```

`hono-handle` does not use `hono/jsx/dom` or any hooks. It has its own small DOM renderer for Hono JSX nodes, so setup components never import or run `useState`, `useRef`, or `useEffect`.

## Why?

Hono JSX already has hooks (`useState`, `useEffect`) and signals (`hono/jsx/signal`). Both keep component state in the runtime and decide when to re-render automatically.

`hono-handle` takes a different approach:

- **Setup runs once per component instance.** Expensive work, timers, and subscriptions are created once.
- **State is a plain variable.** No hook slots, no dependency tracking, no stores.
- **Updates are explicit.** Nothing re-renders until you call `handle.update()`.
- **Rendering stays declarative.** The render function returns JSX; `hono-handle` owns the DOM.
- **No hooks, anywhere.** Not in your components and not inside the library.

It is the same idea as Remix 3's `handle.update()`, packaged for Hono JSX.

## Install

```sh
npm install hono-handle hono
```

`hono` is a peer dependency for its JSX types and runtime. Use `jsxImportSource: "hono/jsx"` (the plain Hono JSX runtime), not `hono/jsx/dom`.

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "hono/jsx"
  }
}
```

## Setup components

A setup component is a function created with `setup()`:

```tsx
const Clock = setup((handle) => {
  let now = new Date();

  const timer = setInterval(() => {
    now = new Date();
    handle.update();
  }, 1000);

  handle.signal.addEventListener("abort", () => clearInterval(timer));

  return () => <time>{now.toLocaleTimeString()}</time>;
});
```

The outer function is the setup scope. It runs once per instance. The returned function is the render function. It runs on the initial render and after every update.

Do not call Hono hooks inside a setup component. Use closure variables for state.

## `handle.update()`

```ts
handle.update();
```

`update()` schedules a render and returns nothing, so event handlers stay plain.

If you need to wait for the commit, use `updateAsync()`:

```ts
const signal = await handle.updateAsync();
```

The promise resolves with an `AbortSignal` after the update commits. The signal is aborted when the component renders again or is removed.

Multiple `update()` calls in the same task are batched into one render.

`update()` and `updateAsync()` throw when:

- the component is rendering,
- they are called before the initial render commits,
- they are called during server rendering.

Calling them during setup logs a warning and resolves after the initial commit; the initial render already includes the setup changes.

After unmount, `update()` does nothing and `updateAsync()` resolves with an already-aborted signal.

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

Context works during client rendering and server rendering.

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
    handle.update();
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

`renderToReadableStream()` is also exported. It currently emits the rendered HTML as a single chunk.

`hono-handle/server` uses its own HTML renderer for Hono JSX nodes. Hono's `renderToString()` is not supported for setup components; use the server entry.

## Roots

```tsx
import { createRoot, render, unmount } from "hono-handle";

const root = render(<App />, container);
root.render(<App />); // reuses the root and component instances

unmount(container); // unmount a root created by render()
```

`render()` is a convenience wrapper around `createRoot()` that caches one root per container. Repeated calls update the existing tree instead of remounting it. The first render clears the container.

`createRoot()` returns a `Root` with `render()` and `unmount()`.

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

Unmounts a tree rendered into the container.

### `Handle<P>`

| Member            | Description                                                         |
| ----------------- | ------------------------------------------------------------------- |
| `id`              | Stable id for the instance.                                         |
| `props`           | Stable props object; values are refreshed before each render.       |
| `signal`          | Aborted when the component is removed.                              |
| `context`         | `set(context, value)` and `get(context)`.                           |
| `update()`        | Schedules a render.                                                 |
| `updateAsync()`   | Schedules a render and resolves with an `AbortSignal` after commit. |
| `queueTask(task)` | Runs `task(signal)` after the next commit.                          |

## Compatibility and limitations

- `hono-handle` consumes Hono JSX nodes but uses its own renderer. Hono hook components, `hono/jsx/dom` intrinsic wrappers, `ErrorBoundary`, and `Suspense` are not supported inside a `hono-handle` tree.
- Plain function components are supported as stateless render functions. They are called on every render and must not use hooks.
- Setup components are synchronous. Do not return a promise from the render function.
- There is no hydration. If you server-render a tree and mount it on the client, setup runs again. Pass the initial state through props or serialize it yourself.
- Context values are keyed by `HandleContext` objects. Keep context keys at module scope.
- `handle.update()` is component-level. It re-renders the component and reconciles its children; it is not fine-grained like signals.
- Fragment and array children use comment anchors internally. A component that returns a single element adds no extra nodes.

## Verification

```sh
npm run test:run          # Node SSR tests
npm run test:browser      # Vitest Browser Mode with the preview provider
npm run test:browser:watch # keep the browser preview open while editing
npm run test:oracles      # oracle tests
npm run test:all          # SSR + browser + oracles
```

`test:browser` uses `@vitest/browser-preview`: it opens a visible Chromium, runs the tests in a real browser, and exits. `test:browser:watch` keeps the preview open. Since this project does not run a CI browser job, the preview provider is the only browser provider configured.

There is no jsdom DOM test suite. The browser suite is the single source of truth for DOM behavior: setup/update/context/queueTask/keyed/root, plus the Ramen CRUD example end to end. `jsdom` remains only as the internal runner for `oracle-gaps`, because opening a browser for every mutant would make mutation runs impractical; it is not used to judge correctness.

Current results:

- Browser Mode: **27 tests passed** in real Chromium, including the Ramen CRUD flow.
- `src/setup.ts`, `src/context.ts`, `src/internal/context.ts`: **0 gaps**.
- `examples/ramen/server/store.ts`: **0 gaps** (68 of 68 mutants killed).
- `src/dom.ts`: 194 gaps remain of 683 mutants (the public update, context, keyed, task, attribute, event, ref, root, and error laws pass; the remaining gaps are mostly unreached defensive branches and equivalent mutants).
- `src/server.ts` and `src/internal/value.ts`: 53 gaps remain of 242 mutants (mostly value and attribute edge branches).

The example store is also covered by `oracles/ramen-store.oracle.test.ts`. Closing the remaining renderer gaps is the next verification step.

## Development

```sh
npm install
npm run test:run
npm run check
npm run build
```

## Example

See [`examples/ramen`](./examples/ramen) for a CRUD app built with the Ramen API.

## License

MIT
