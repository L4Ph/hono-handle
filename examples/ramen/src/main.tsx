/** @jsxImportSource hono-handle */
import { render } from "hono-handle";
import { App } from "./app.js";
import "./styles.css";

const container = document.getElementById("app");
if (!container) {
  throw new Error("Missing #app element");
}

const root = render(<App />, container);

if (import.meta.hot) {
  import.meta.hot.dispose(() => root.unmount());
}
