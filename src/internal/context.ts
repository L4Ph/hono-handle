import type { HandleContext } from "../types.js";

type AnyHandleContext = HandleContext<unknown>;

export type HandleContextMap = ReadonlyMap<symbol, unknown>;

const stack: Array<Map<AnyHandleContext, unknown>> = [];

/**
 * Build the context values visible to a component from its ancestors.
 * Later frames (nearer providers) override earlier ones.
 */
export const snapshotContext = (): HandleContextMap => {
  const snapshot = new Map<symbol, unknown>();
  for (const frame of stack) {
    for (const [context, value] of frame) {
      snapshot.set(context.key, value);
    }
  }
  return snapshot;
};

export const pushContext = (values: Map<AnyHandleContext, unknown>): void => {
  stack.push(values);
};

export const popContext = (): void => {
  stack.pop();
};

export const getContextValue = <T>(snapshot: HandleContextMap, context: HandleContext<T>): T =>
  snapshot.has(context.key) ? (snapshot.get(context.key) as T) : context.defaultValue;
