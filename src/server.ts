import type { Child } from "hono/jsx";
import { getContextValue, popContext, pushContext, snapshotContext } from "./internal/context.js";
import type { ContextMap } from "./internal/context.js";
import { nextComponentId, resetComponentIds } from "./internal/ids.js";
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
import type { Component, Handle } from "./types.js";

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

const EMPTY_MARKER = "<!--$-->";
const FRAGMENT_START = "<!--[-->";
const FRAGMENT_END = "<!--]-->";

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
    return EMPTY_MARKER;
  }
  if (isPromiseLike(vnode)) {
    throw new Error("hono-handle does not support async render results. Return JSX synchronously.");
  }
  if (Array.isArray(vnode)) {
    return `${FRAGMENT_START}${vnode.map((child) => renderVNode(child)).join("")}${FRAGMENT_END}`;
  }
  if (!isVNode(vnode)) {
    return isEscapedString(vnode) ? valueToString(vnode) : escapeHtml(valueToString(vnode));
  }
  if (isFragmentVNode(vnode)) {
    return `${FRAGMENT_START}${getChildren(vnode)
      .map((child) => renderVNode(child))
      .join("")}${FRAGMENT_END}`;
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
    return renderComponent(vnode, vnode.tag as Component<AnyProps>);
  }
  throw new Error(`Unsupported JSX tag: ${String(vnode.tag)}`);
};

const renderComponent = (vnode: VNodeObject, component: Component<AnyProps, unknown>): string => {
  const contextValues = new Map<Function, unknown>();
  const contextSnapshot: ContextMap = snapshotContext();
  const props = getProps(vnode) as AnyProps;
  const handle: Handle<AnyProps, unknown> = {
    id: nextComponentId(),
    props,
    signal: new AbortController().signal,
    context: {
      set(value) {
        contextValues.set(component, value);
      },
      get(provider) {
        return getContextValue(contextSnapshot, provider);
      },
    },
    update() {
      throw new Error(
        "handle.update() cannot be called during server rendering. Move browser-only work into an event handler or handle.queueTask().",
      );
    },
    queueTask() {
      // Tasks do not run during server rendering.
    },
  };

  const render = component(handle);
  if (typeof render !== "function") {
    const name =
      (component as { displayName?: string }).displayName || component.name || "Anonymous";
    throw new Error(`${name} must return a render function, received ${typeof render}`);
  }
  pushContext(contextValues);
  try {
    return renderVNode(render());
  } finally {
    popContext();
  }
};

const renderHtml = (vnode: Child): string => {
  resetComponentIds();
  return renderVNode(vnode);
};

/**
 * Render a tree to HTML. `handle.update()` throws and `handle.queueTask()`
 * does nothing.
 */
export const renderToString = async (vnode: Child): Promise<string> => renderHtml(vnode);

/**
 * Render a tree to a readable stream. The current implementation emits a
 * single HTML chunk, but the API is ready for real streaming.
 */
export const renderToStream = (vnode: Child): ReadableStream<Uint8Array> => {
  const html = renderHtml(vnode);
  const bytes = new TextEncoder().encode(html);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
};
