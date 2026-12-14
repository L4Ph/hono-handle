import type { Child } from "hono/jsx";
import {
  renderToReadableStream as honoRenderToReadableStream,
  renderToString as honoRenderToString,
} from "hono/jsx/dom/server";
import type { RenderToReadableStreamOptions, RenderToStringOptions } from "hono/jsx/dom/server";
import { enterServerMode } from "./internal/mode.js";

export type { RenderToReadableStreamOptions, RenderToStringOptions };

/**
 * Run a function with setup components in server mode.
 *
 * `handle.update()` throws and `handle.queueTask()` does nothing inside.
 */
export const withServerMode = <T>(fn: () => T): T => {
  const release = enterServerMode();
  try {
    return fn();
  } finally {
    release();
  }
};

/**
 * Render a tree to HTML with `handle.update()` unavailable.
 */
export const renderToString = (element: Child, options: RenderToStringOptions = {}): string => {
  const release = enterServerMode();
  try {
    return honoRenderToString(element, options);
  } finally {
    release();
  }
};

const wrapServerStream = (stream: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> => {
  const reader = stream.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const release = enterServerMode();
      try {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
          return;
        }
        controller.enqueue(value);
      } catch (error) {
        controller.error(error);
      } finally {
        release();
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
};

/**
 * Render a tree to a readable stream with `handle.update()` unavailable.
 */
export const renderToReadableStream = async (
  element: Child,
  options: RenderToReadableStreamOptions = {},
): Promise<ReadableStream<Uint8Array>> => {
  const release = enterServerMode();
  let stream: ReadableStream<Uint8Array>;
  try {
    stream = await honoRenderToReadableStream(element, options);
  } finally {
    release();
  }
  return wrapServerStream(stream);
};
