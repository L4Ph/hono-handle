import type { FC } from "hono/jsx";
import type { SetupFunction } from "./types.js";

export const SETUP_COMPONENT = Symbol("hono-handle.setup");

export type HandleComponent<P = {}> = FC<P> & {
  [SETUP_COMPONENT]: SetupFunction<P>;
};

/**
 * Create a component whose setup function runs once per instance.
 *
 * The setup function receives a handle and returns a render function.
 * State lives in the setup closure; call `handle.update()` when the UI
 * should render again.
 */
export const setup = <P extends {} = {}>(setupFn: SetupFunction<P>): HandleComponent<P> => {
  const Component = ((_props: P) => {
    throw new Error(
      "hono-handle setup components must be rendered with hono-handle's render(), createRoot(), or renderToString().",
    );
  }) as unknown as HandleComponent<P>;
  Component[SETUP_COMPONENT] = setupFn;
  Component.displayName = setupFn.name || "HandleComponent";
  return Component;
};
