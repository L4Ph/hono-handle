# SPA vs SSR

The two examples use the same component runtime and almost the same client entry. The difference is **what HTML the browser receives first**.

|                         | SPA (`spa`)                             | SSR (`ramen`)                           |
| ----------------------- | --------------------------------------- | --------------------------------------- |
| Initial HTML for `#app` | Empty                                   | Rendered by `renderToString()`          |
| App runs on the server  | No                                      | Yes, once per request                   |
| First paint             | Loading state / empty                   | Real content                            |
| Data                    | Fetched after mount                     | Passed as props from the server         |
| Client entry            | `createRoot(container).render(<App />)` | `createRoot(container).render(<App />)` |
| First client render     | Mount                                   | Hydrate existing DOM                    |
| JS disabled             | No UI                                   | Server HTML is visible                  |
| Hono routes             | `/api/*` + static assets                | `/` SSR + `/api/*` + static assets      |

## The client code is intentionally almost identical

SPA:

```tsx
const root = createRoot(document.getElementById("app")!);
root.render(<App />);
```

SSR:

```tsx
const initialShops = window.__INITIAL_SHOPS__;
const root = createRoot(document.getElementById("app")!);
root.render(<App initialShops={initialShops} />);
```

`createRoot().render()` hydrates when the container already has markup, and mounts when it is empty. So the client-side code does not need a separate `hydrate()` call.

## See the difference with curl

Start both examples, then compare the initial HTML:

```sh
npm run example:spa
curl -s http://localhost:5174/ | grep -A2 'id="app"'
# <div id="app"></div>

npm run example:ramen
curl -s http://localhost:5173/ | grep -o 'shop-card' | wc -l
# 111
```

Or disable JavaScript and reload:

- SPA: empty page
- SSR: rendered shops and text

## Where to look in the code

SPA:

- `examples/spa/index.html` — empty `<div id="app"></div>`
- `examples/spa/server/index.ts` — API and static files only
- `examples/spa/src/app.tsx` — fetches data after mount

SSR:

- `examples/ramen/server/index.ts` — `renderToString(<App />)` for `GET /`
- `examples/ramen/server/page.ts` — puts the rendered HTML and initial data into the document
- `examples/ramen/src/main.tsx` — same `createRoot`, but the container is already filled

Rule of thumb: if `curl` shows the app's content, it is SSR; if it only shows an empty shell, it is SPA.
