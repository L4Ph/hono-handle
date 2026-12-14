/** @jsxImportSource hono-handle */
import { renderToString } from "hono-handle/server";
import { App } from "../src/app.js";

import type { Shop } from "./store.js";

export const renderApp = (shops: Shop[]): string => renderToString(<App initialShops={shops} />);
