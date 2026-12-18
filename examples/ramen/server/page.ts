import type { Shop } from "./store.js";

const escapeJson = (value: unknown): string => JSON.stringify(value).replace(/</g, "\\u003c");

const clientScript = import.meta.env.DEV ? "/src/main.tsx" : "/assets/client.js";
const clientStyle = import.meta.env.DEV ? undefined : "/assets/main.css";

const pageHead = (shops: Shop[]): string => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link
      rel="icon"
      href="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22%3E%3Ctext y=%22.9em%22 font-size=%2290%22%3E🍜%3C/text%3E%3C/svg%3E"
    />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="description" content="A Ramen API CRUD example built with hono-handle." />
    <title>Ramen CRUD — hono-handle</title>
    ${clientStyle ? `<link rel="stylesheet" href="${clientStyle}" />` : ""}
  </head>
  <body>
    <script>window.__INITIAL_SHOPS__ = ${escapeJson(shops)};</script>
    <!-- SSR: renderToString() has already filled #app. The client hydrates it. -->
    <div id="app">`;

const pageTail = (): string => `</div>
    <script type="module" src="${clientScript}"></script>
  </body>
</html>`;

export const page = (body: string, shops: Shop[]): string =>
  `${pageHead(shops)}${body}${pageTail()}`;

export const streamPage = (
  body: ReadableStream<Uint8Array>,
  shops: Shop[],
): ReadableStream<Uint8Array> => {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(encoder.encode(pageHead(shops)));
      const reader = body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        controller.enqueue(value);
      }
      controller.enqueue(encoder.encode(pageTail()));
      controller.close();
    },
  });
};
