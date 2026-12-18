# Todo SPA example

A **client-only SPA** built with `hono-handle`. There is no SSR and no hydration: the browser mounts into an empty `#app`, then `handle.update()` drives the UI.

Compare this with the SSR Ramen example.

## Run

From the repository root:

```sh
npm install
npm run example:spa
```

This starts:

- the Hono API on `http://localhost:8788`
- the Vite client on `http://localhost:5174` (proxying `/api` to 8788)

Open `http://localhost:5174`.

Production:

```sh
npm run example:spa:build
npm run example:spa:start
# UI and API: http://localhost:8788
```

## How it works

- `src/main.tsx` calls `createRoot(container).render(<App />)` on an empty container.
- `server/app.ts` chains Hono routes and exports `AppType`.
- `src/api.ts` uses Hono RPC (`hc<AppType>`) for the typed API client.
- `src/app.tsx` keeps todos in closures and calls `handle.update()` after data changes.
- `handle.queueTask()` focuses the input after mount.
- `handle.signal` aborts the initial request on unmount.
- Keyed `TodoItem` components preserve their identity while the list changes.
- `server/index.ts` serves the API in dev and the built SPA in production.
