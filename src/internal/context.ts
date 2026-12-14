import { createContext } from "hono/jsx";
import type { HandleContext } from "../types.js";

type AnyHandleContext = HandleContext<unknown>;

export type HandleContextMap = ReadonlyMap<AnyHandleContext, unknown>;

/**
 * A single Hono context carries the whole handle-context map. This lets
 * setup components use context without adding a hook per context, and it
 * follows Hono's context handling for SSR and async components.
 */
export const HandleContextRoot = createContext<HandleContextMap>(
  new Map<AnyHandleContext, unknown>(),
);

export const getContextValue = <T>(contexts: HandleContextMap, context: HandleContext<T>): T =>
  contexts.has(context as AnyHandleContext)
    ? (contexts.get(context as AnyHandleContext) as T)
    : context.defaultValue;
