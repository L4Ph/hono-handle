# Ramen CRUD example

A small CRUD app built with `hono-handle`, Hono, and the [Ramen API](https://github.com/yusukebe/ramen-api), running on Cloudflare Workers.

## Run

From the repository root:

```sh
npm install
npm run example:ramen
```

This starts one Cloudflare dev server at `http://localhost:5173`. `cf dev` runs Vite and the Worker in `workerd` together:

- Hono renders the SSR page and serves the REST API.
- Vite serves the client modules with HMR.

Arguments after `--` are forwarded to Vite, so `--host`, `--port`, and the other Vite dev flags work:

```sh
cd examples/ramen
npm run dev -- --host 0.0.0.0 --port 8787
```

The store seeds lazily on the first request from `https://ramen-api.dev/shops`. If the API is unavailable, it falls back to a few built-in shops.

## Development vs production

Development is a single process: Vite serves the client modules, and the Worker runs in the Workers runtime. There is no separate Node server or client dev server.

`cf build` writes Cloudflare Build Output to `examples/ramen/.cloudflare/output/v1/`. To preview the production build locally:

```sh
npm run example:ramen:build
npm run example:ramen:start
# App + API: http://localhost:4173
```

The Worker renders the HTML shell, so the client build starts at `src/main.tsx` instead of an `index.html`. The client entry and stylesheet use fixed names (`/assets/client.js`, `/assets/main.css`) so the Worker can reference them without a manifest lookup.

The client calls `createRoot().render()`; the first render hydrates the server markup and restores component state.

## Deploy

Sign in to Cloudflare once, then deploy the Worker (`hono-handle-ramen`):

```sh
npx cf auth login
npm run example:ramen:deploy
```

You can validate the build without uploading it with `cf deploy --dry-run` from `examples/ramen`.

## What it demonstrates

- Setup components with state in closures
- Server rendering with `renderToString` and hydration on the first `createRoot().render()`
- `handle.update()` for every list, form, and toast change
- `handle.context` for the toast notifier shared by cards and details
- `handle.queueTask` for focusing the form input after it mounts
- `handle.id` for a form label/input pair
- `handle.signal` for aborting requests and timers on unmount
- Keyed child components that keep their state when the list reorders
- One Worker entry for SSR, static assets, and the REST API
- The `cf` CLI for dev, build, preview, and deploy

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

The store is in memory and scoped to a Worker isolate. It resets when the isolate restarts and is not shared between isolates, so this example is not durable storage.

## Credit

Shop data and photos come from [Ramen API](https://github.com/yusukebe/ramen-api). Photos are CC/BY; photo credits are shown in the UI.
