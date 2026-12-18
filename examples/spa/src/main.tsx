/** @jsxImportSource hono-handle */
import { createRoot } from "hono-handle";
import { App } from "./app.js";
import "./styles.css";

const container = document.getElementById("app");
if (!container) {
  throw new Error("Missing #app element");
}

// SPA: #app is empty, so this first render mounts the tree.
const root = createRoot(container);
root.render(<App />);

if (import.meta.hot) {
  import.meta.hot.dispose(() => root.unmount());
}
