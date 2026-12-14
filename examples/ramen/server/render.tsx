/** @jsxImportSource hono-handle */
import { renderToStream, renderToString } from "hono-handle/server";
import { App } from "../src/app.js";
import type { Shop } from "./store.js";

export const renderApp = async (shops: Shop[]): Promise<string> =>
  renderToString(<App initialShops={shops} />);

export const renderAppStream = (shops: Shop[]): ReadableStream<Uint8Array> =>
  renderToStream(<App initialShops={shops} />);
