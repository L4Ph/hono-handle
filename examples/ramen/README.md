# Ramen CRUD example

A small CRUD app built with `hono-handle`, Hono, and the [Ramen API](https://github.com/yusukebe/ramen-api).

## Run

From the repository root:

```sh
npm install
npm run example:ramen
```

This starts:

- the Hono API on `http://localhost:8787`
- the Vite client on `http://localhost:5173` (proxying `/api` to 8787)

The server seeds an in-memory store from `https://ramen-api.dev/shops`. If the API is unavailable, it falls back to a few built-in shops.

## Development vs production

Development runs two processes:

- Hono on `http://localhost:8787` renders the SSR page and serves the API.
- Vite on `http://localhost:5173` serves the transformed client modules and HMR. Open the app at 8787, not 5173.

In production, Vite writes `dist/`, and Hono serves the SSR page, the built assets, and the API from one process:

```sh
npm run example:ramen:build
npm run example:ramen:start
# UI and API: http://localhost:8787
```

The client calls `createRoot().render()`; the first render hydrates the server markup and restores component state. Vite is only the client build/dev server; Hono is the application server.

## What it demonstrates

- Setup components with state in closures
- Server rendering with `renderToString` and hydration on the first `createRoot().render()`
- `handle.update()` for every list, form, and toast change
- `handle.context` for the toast notifier shared by cards and details
- `handle.queueTask` for focusing the form input after it mounts
- `handle.id` for a form label/input pair
- `handle.signal` for aborting requests and timers on unmount
- Keyed child components that keep their state when the list reorders
- One Hono server entry for SSR, static assets, and the REST API

## API

| Method   | Path               | Description                     |
| -------- | ------------------ | ------------------------------- |
| `GET`    | `/api/shops?q=`    | List or search shops            |
| `GET`    | `/api/shops/:id`   | Read one shop                   |
| `GET`    | `/stream`          | SSR page via `renderToStream()` |
| `POST`   | `/api/shops`       | Create a shop                   |
| `PATCH`  | `/api/shops/:id`   | Update a shop                   |
| `DELETE` | `/api/shops/:id`   | Delete a shop                   |
| `POST`   | `/api/shops/reset` | Restore the seeded data         |
| `GET`    | `/api/meta`        | Store and source metadata       |

The store is in memory. Restarting the API server resets it.

## Production build

```sh
npm run example:ramen:build
npm run example:ramen:start
```

`server/index.ts` serves `examples/ramen/dist` and falls back to `index.html`.

## Credit

Shop data and photos come from [Ramen API](https://github.com/yusukebe/ramen-api). Photos are CC/BY; photo credits are shown in the UI.
