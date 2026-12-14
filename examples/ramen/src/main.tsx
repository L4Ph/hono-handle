/** @jsxImportSource hono-handle */
import { hydrate } from "hono-handle";
import { App } from "./app.js";
import type { Shop } from "./api.js";
import "./styles.css";

const container = document.getElementById("app");
if (!container) {
  throw new Error("Missing #app element");
}

const initialShops = (window as { __INITIAL_SHOPS__?: Shop[] }).__INITIAL_SHOPS__;
const root = hydrate(<App initialShops={initialShops} />, container);

if (import.meta.hot) {
  import.meta.hot.dispose(() => root.unmount());
}
