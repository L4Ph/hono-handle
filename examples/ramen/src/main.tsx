/** @jsxImportSource hono-handle */
import { createRoot } from "hono-handle";
import { App } from "./app.js";
import type { Shop } from "./api.js";
import "./styles.css";

const container = document.getElementById("app");
if (!container) {
  throw new Error("Missing #app element");
}

const initialShops = (window as { __INITIAL_SHOPS__?: Shop[] }).__INITIAL_SHOPS__;
// SSR: #app already contains server-rendered markup, so this first render hydrates.
const root = createRoot(container);
root.render(<App initialShops={initialShops} />);

if (import.meta.hot) {
  import.meta.hot.dispose(() => root.unmount());
}
