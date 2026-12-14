import type { Child } from "hono/jsx";
import { getContextValue, popContext, pushContext, snapshotContext } from "./internal/context.js";
import type { HandleContextMap } from "./internal/context.js";
import { nextComponentId } from "./internal/ids.js";
import { isEscapedString, valueToString } from "./internal/value.js";
import {
  getChildren,
  getProps,
  isFragmentVNode,
  isEmpty,
  isPromiseLike,
  isText,
  isVNode,
} from "./internal/vnode.js";
import type { VNodeObject } from "./internal/vnode.js";
import { SETUP_COMPONENT } from "./setup.js";
import type { Handle, HandleContext } from "./types.js";

type AnyProps = Record<string, unknown>;

const VOID_ELEMENTS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

const BOOLEAN_PROPS = new Set([
  "disabled",
  "checked",
  "selected",
  "readOnly",
  "required",
  "multiple",
  "autofocus",
  "hidden",
  "open",
]);

const escapeHtml = (value: string): string =>
  value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character] as string,
  );

const styleToString = (style: unknown): string => {
  if (style == null) {
    return "";
  }
  if (typeof style === "string") {
    return style;
  }
  if (typeof style !== "object") {
    return valueToString(style);
  }
  return Object.entries(style)
    .filter(([, value]) => value != null && value !== false)
    .map(([key, value]) => {
      const name = key.startsWith("--")
        ? key
        : key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
      return `${name}:${valueToString(value)}`;
    })
    .join(";");
};

const isEventProp = (key: string): boolean =>
  key.startsWith("on") && key.length > 2 && key[2] >= "A" && key[2] <= "Z";

const getInnerHTML = (props: Record<string, unknown>): string | undefined => {
  const dangerous = props.dangerouslySetInnerHTML;
  if (dangerous && typeof dangerous === "object" && "__html" in dangerous) {
    const html = (dangerous as { __html?: unknown }).__html;
    return html == null ? "" : valueToString(html);
  }
  if (props.innerHTML != null) {
    return valueToString(props.innerHTML);
  }
  return undefined;
};

const attributeName = (key: string): string => {
  if (key === "className") {
    return "class";
  }
  if (key === "htmlFor") {
    return "for";
  }
  if (key === "tabIndex") {
    return "tabindex";
  }
  if (key === "readOnly") {
    return "readonly";
  }
  if (key === "autoFocus") {
    return "autofocus";
  }
  if (key === "colSpan") {
    return "colspan";
  }
  if (key === "rowSpan") {
    return "rowspan";
  }
  return key;
};

const renderAttrs = (props: Record<string, unknown>): string => {
  let result = "";
  for (const [key, value] of Object.entries(props)) {
    if (
      key === "children" ||
      key === "key" ||
      key === "ref" ||
      key === "dangerouslySetInnerHTML" ||
      key === "innerHTML" ||
      isEventProp(key)
    ) {
      continue;
    }
    if (key === "style") {
      const style = styleToString(value);
      if (style) {
        result += ` style="${escapeHtml(style)}"`;
      }
      continue;
    }
    if (value == null || value === false) {
      continue;
    }
    if (value === true || BOOLEAN_PROPS.has(key)) {
      if (value) {
        result += ` ${attributeName(key)}=""`;
      }
      continue;
    }
    result += ` ${attributeName(key)}="${escapeHtml(valueToString(value))}"`;
  }
  return result;
};

const renderVNode = (vnode: Child): string => {
  if (isText(vnode)) {
    return escapeHtml(String(vnode));
  }
  if (isEmpty(vnode)) {
    return "";
  }
  if (isPromiseLike(vnode)) {
    throw new Error("hono-handle does not support async render results. Return JSX synchronously.");
  }
  if (Array.isArray(vnode)) {
    return vnode.map((child) => renderVNode(child)).join("");
  }
  if (!isVNode(vnode)) {
    return isEscapedString(vnode) ? valueToString(vnode) : escapeHtml(valueToString(vnode));
  }
  if (isFragmentVNode(vnode)) {
    return getChildren(vnode)
      .map((child) => renderVNode(child))
      .join("");
  }
  if (typeof vnode.tag === "string") {
    const tag = vnode.tag;
    const attrs = renderAttrs(vnode.props);
    if (VOID_ELEMENTS.has(tag)) {
      return `<${tag}${attrs}>`;
    }
    const innerHTML = getInnerHTML(vnode.props);
    const content =
      innerHTML !== undefined
        ? innerHTML
        : getChildren(vnode)
            .map((child) => renderVNode(child))
            .join("");
    return `<${tag}${attrs}>${content}</${tag}>`;
  }
  if (typeof vnode.tag === "function") {
    const setupFn = (vnode.tag as unknown as Record<symbol, unknown>)[SETUP_COMPONENT] as
      | ((handle: Handle<AnyProps>) => () => Child)
      | undefined;
    if (setupFn) {
      return renderSetupComponent(vnode, setupFn);
    }
    return renderVNode((vnode.tag as Function)(getProps(vnode)));
  }
  throw new Error(`Unsupported JSX tag: ${String(vnode.tag)}`);
};

const renderSetupComponent = (
  vnode: VNodeObject,
  setupFn: (handle: Handle<AnyProps>) => () => Child,
): string => {
  const contextValues = new Map<HandleContext<unknown>, unknown>();
  const contextSnapshot: HandleContextMap = snapshotContext();
  const props = getProps(vnode) as AnyProps;
  const handle: Handle<AnyProps> = {
    id: nextComponentId(),
    props,
    signal: new AbortController().signal,
    context: {
      set(context, value) {
        contextValues.set(context as HandleContext<unknown>, value);
      },
      get(context) {
        return getContextValue(contextSnapshot, context);
      },
    },
    update() {
      throw new Error(
        "handle.update() cannot be called during server rendering. Move browser-only work into an event handler or handle.queueTask().",
      );
    },
    updateAsync() {
      throw new Error(
        "handle.update() cannot be called during server rendering. Move browser-only work into an event handler or handle.queueTask().",
      );
    },
    queueTask() {
      // Tasks do not run during server rendering.
    },
  };

  const render = setupFn(handle);
  pushContext(contextValues);
  try {
    return renderVNode(render());
  } finally {
    popContext();
  }
};

/**
 * Render a tree to HTML. `handle.update()` throws and `handle.queueTask()`
 * does nothing.
 */
export const renderToString = (vnode: Child): string => renderVNode(vnode);

/**
 * Render a tree to a readable stream. The current implementation renders
 * the tree to a single HTML chunk.
 */
export const renderToReadableStream = async (vnode: Child): Promise<ReadableStream<Uint8Array>> => {
  const html = renderVNode(vnode);
  const bytes = new TextEncoder().encode(html);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
};
