import type { HandleContext } from "./types.js";

/**
 * Create a context key for `handle.context.set()` and `handle.context.get()`.
 *
 * @param defaultValue The value returned when no ancestor provides a value.
 * @param name A name used for debugging.
 */
export const createHandleContext = <T>(
  defaultValue: T,
  name = "handle-context",
): HandleContext<T> => ({
  key: Symbol(name),
  defaultValue,
  name,
});
