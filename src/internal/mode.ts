let serverDepth = 0;

const hasDOM = (): boolean =>
  typeof window !== "undefined" &&
  typeof document !== "undefined" &&
  typeof document.createElement === "function";

/**
 * Whether setup components are being rendered on the server.
 *
 * The server entry point force-enables server mode for the duration of a
 * render. Outside of that, the presence of a DOM determines the mode.
 */
export const isServer = (): boolean => serverDepth > 0 || !hasDOM();

/**
 * Force server mode until the returned function is called.
 */
export const enterServerMode = (): (() => void) => {
  serverDepth++;
  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    serverDepth--;
  };
};
