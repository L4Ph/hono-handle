import type { Child } from "hono/jsx";
import { getContextValue, popContext, pushContext, snapshotContext } from "./internal/context.js";
import type { HandleContextMap } from "./internal/context.js";
import { nextComponentId } from "./internal/ids.js";
import { valueToString } from "./internal/value.js";
import {
  getChildren,
  getKey,
  getProps,
  isFragmentVNode,
  isEmpty,
  isPromiseLike,
  isText,
  isVNode,
} from "./internal/vnode.js";
import type { VNodeObject } from "./internal/vnode.js";
import type { Component, Handle, HandleContext, Root, RootOptions, Task } from "./types.js";

type AnyProps = Record<string, unknown>;
type Container = HTMLElement | DocumentFragment;

type ComponentInstance = {
  tag: Function;
  component: Component<AnyProps>;
  handle: Handle<AnyProps>;
  render: () => Child;
  phase: "setup" | "render" | "idle";
  committed: boolean;
  removed: boolean;
  connected: AbortController;
  updateController: AbortController;
  pendingTasks: Task[];
  currentTasks: Task[];
  pendingUpdates: Array<(signal: AbortSignal) => void>;
  contextValues: Map<HandleContext<unknown>, unknown>;
  contextSnapshot: HandleContextMap;
  mount?: ComponentMount;
};

type TextMount = {
  kind: "text";
  parent: Node;
  node: Text;
  value: string;
  key?: unknown;
};

type EmptyMount = {
  kind: "empty";
  parent: Node;
  node: Comment;
  key?: unknown;
};

type ElementMount = {
  kind: "element";
  parent: Node;
  node: Element;
  tag: string;
  key?: unknown;
  children: Mount[];
  props: Record<string, unknown>;
  listeners: Map<string, EventListener>;
  refCleanup?: () => void;
  hasInnerHTML: boolean;
};

type ComponentMount = {
  kind: "component";
  parent: Node;
  tag: Function;
  key: unknown;
  instance: ComponentInstance;
  output: Mount;
  vnode: VNodeObject;
};

type FragmentMount = {
  kind: "fragment";
  parent: Node;
  key: unknown;
  start: Comment;
  end: Comment;
  children: Mount[];
};

type Mount = TextMount | EmptyMount | ElementMount | ComponentMount | FragmentMount;

type VNode = Child | VNodeObject;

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

const EVENT_ALIASES: Record<string, string> = {
  doubleclick: "dblclick",
};

const isEventProp = (key: string): boolean =>
  key.startsWith("on") && key.length > 2 && key[2] >= "A" && key[2] <= "Z";

const getEventSpec = (key: string): { type: string; capture: boolean } | null => {
  if (!isEventProp(key)) {
    return null;
  }
  let name = key.slice(2);
  let capture = false;
  if (name.endsWith("Capture")) {
    capture = true;
    name = name.slice(0, -7);
  }
  const type = name.toLowerCase();
  return { type: EVENT_ALIASES[type] || type, capture };
};

const isVoidElement = (tag: string): boolean => VOID_ELEMENTS.has(tag);

const componentName = (tag: Function): string =>
  (tag as { displayName?: string }).displayName || tag.name || "Anonymous";

const getNodes = (mount: Mount): Node[] => {
  switch (mount.kind) {
    case "text":
    case "empty":
    case "element":
      return [mount.node];
    case "component":
      return getNodes(mount.output);
    case "fragment":
      return [mount.start, ...mount.children.flatMap((child) => getNodes(child)), mount.end];
  }
};

const reportError = (error: unknown): void => {
  queueMicrotask(() => {
    throw error;
  });
};

const runTasks = (tasks: Task[], signal: AbortSignal): void => {
  for (const task of tasks) {
    try {
      task(signal);
    } catch (error) {
      reportError(error);
    }
  }
};

const syncProps = (target: AnyProps, next: AnyProps): void => {
  for (const key of Reflect.ownKeys(target)) {
    if (!Object.prototype.hasOwnProperty.call(next, key)) {
      delete target[key as string];
    }
  }
  Object.assign(target, next);
};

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

const setRef = (el: Element, ref: unknown, mount: ElementMount): void => {
  if (typeof ref === "function") {
    const cleanup = (ref as (el: Element | null) => void | (() => void))(el);
    mount.refCleanup =
      typeof cleanup === "function"
        ? cleanup
        : () => {
            (ref as (el: Element | null) => void)(null);
          };
    return;
  }
  if (ref && typeof ref === "object" && "current" in ref) {
    (ref as { current: Element | null }).current = el;
    mount.refCleanup = () => {
      (ref as { current: Element | null }).current = null;
    };
  }
};

const clearRef = (mount: ElementMount): void => {
  mount.refCleanup?.();
  mount.refCleanup = undefined;
};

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

const updateElementProps = (mount: ElementMount, nextProps: Record<string, unknown>): void => {
  const el = mount.node;
  const prevProps = mount.props;
  const next = { ...nextProps };

  const prevRef = prevProps.ref;
  const nextRef = next.ref;
  if (prevRef !== nextRef) {
    clearRef(mount);
    if (nextRef != null) {
      setRef(el, nextRef, mount);
    }
  }

  const innerHTML = getInnerHTML(next);
  if (innerHTML !== undefined) {
    for (const child of mount.children.splice(0)) {
      unmountMount(child);
    }
    if (el.innerHTML !== innerHTML) {
      el.innerHTML = innerHTML;
    }
    mount.hasInnerHTML = true;
  } else if (mount.hasInnerHTML) {
    el.innerHTML = "";
    mount.hasInnerHTML = false;
  }

  for (const key of Object.keys(prevProps)) {
    if (key in next || key === "children" || key === "key" || key === "ref") {
      continue;
    }
    const spec = getEventSpec(key);
    if (spec) {
      const handler = mount.listeners.get(key);
      if (handler) {
        el.removeEventListener(spec.type, handler, spec.capture);
        mount.listeners.delete(key);
      }
      continue;
    }
    if (key === "style") {
      el.removeAttribute("style");
    } else if (key === "className" || key === "class") {
      el.removeAttribute("class");
    } else if (key === "htmlFor") {
      el.removeAttribute("for");
    } else if (key === "dangerouslySetInnerHTML" || key === "innerHTML") {
      if (!mount.hasInnerHTML) {
        el.innerHTML = "";
      }
    } else if (key === "value") {
      (el as HTMLInputElement).value = "";
    } else if (BOOLEAN_PROPS.has(key)) {
      (el as unknown as Record<string, unknown>)[key] = false;
    } else {
      el.removeAttribute(key === "tabIndex" ? "tabindex" : key);
    }
  }

  for (const [key, value] of Object.entries(next)) {
    if (key === "children" || key === "key" || key === "ref") {
      continue;
    }
    const spec = getEventSpec(key);
    if (spec) {
      const prevHandler = mount.listeners.get(key);
      if (prevHandler && prevHandler !== value) {
        el.removeEventListener(spec.type, prevHandler, spec.capture);
        mount.listeners.delete(key);
      }
      if (typeof value === "function") {
        el.addEventListener(spec.type, value as EventListener, spec.capture);
        mount.listeners.set(key, value as EventListener);
      }
      continue;
    }
    if (key === "dangerouslySetInnerHTML" || key === "innerHTML") {
      continue;
    }
    if (key === "style") {
      const style = styleToString(value);
      if (style) {
        el.setAttribute("style", style);
      } else {
        el.removeAttribute("style");
      }
    } else if (key === "className" || key === "class") {
      if (value == null || value === false) {
        el.removeAttribute("class");
      } else {
        el.setAttribute("class", valueToString(value));
      }
    } else if (key === "htmlFor") {
      el.setAttribute("for", String(value));
    } else if (key === "value") {
      const nextValue = valueToString(value);
      if ((el as HTMLInputElement).value !== nextValue) {
        (el as HTMLInputElement).value = nextValue;
      }
    } else if (BOOLEAN_PROPS.has(key)) {
      (el as unknown as Record<string, unknown>)[key] = Boolean(value);
    } else if (value == null || value === false) {
      el.removeAttribute(key === "tabIndex" ? "tabindex" : key);
    } else if (value === true) {
      el.setAttribute(key === "tabIndex" ? "tabindex" : key, "");
    } else {
      el.setAttribute(key === "tabIndex" ? "tabindex" : key, valueToString(value));
    }
  }

  mount.props = next;
};

const isCompatible = (mount: Mount, vnode: VNode): boolean => {
  if (isText(vnode)) {
    return mount.kind === "text";
  }
  if (isEmpty(vnode)) {
    return mount.kind === "empty";
  }
  if (Array.isArray(vnode)) {
    return mount.kind === "fragment";
  }
  if (!isVNode(vnode)) {
    return false;
  }
  if (isFragmentVNode(vnode)) {
    return mount.kind === "fragment";
  }
  if (typeof vnode.tag === "string") {
    return mount.kind === "element" && mount.tag === vnode.tag;
  }
  if (typeof vnode.tag === "function") {
    return mount.kind === "component" && mount.tag === vnode.tag;
  }
  return false;
};

const placeMounts = (parent: Node, mounts: Mount[], before: Node | null): void => {
  let cursor = before;
  for (let i = mounts.length - 1; i >= 0; i--) {
    const nodes = getNodes(mounts[i]);
    for (let j = nodes.length - 1; j >= 0; j--) {
      const node = nodes[j];
      if (node.parentNode !== parent || node.nextSibling !== cursor) {
        parent.insertBefore(node, cursor);
      }
      cursor = node;
    }
  }
};

const patchChildren = (
  parent: Node,
  before: Node | null,
  mounts: Mount[],
  children: Child[],
): Mount[] => {
  const keyed = new Map<unknown, Mount>();
  const unkeyed: Mount[] = [];
  for (const mount of mounts) {
    if (mount.key != null) {
      keyed.set(mount.key, mount);
    } else {
      unkeyed.push(mount);
    }
  }

  const next: Mount[] = [];
  for (const child of children) {
    const key = getKey(child);
    let old: Mount | undefined;
    if (key != null) {
      const candidate = keyed.get(key);
      if (candidate && isCompatible(candidate, child)) {
        old = candidate;
        keyed.delete(key);
      }
    } else {
      const index = unkeyed.findIndex((candidate) => isCompatible(candidate, child));
      if (index !== -1) {
        old = unkeyed[index];
        unkeyed.splice(index, 1);
      }
    }

    if (old) {
      next.push(patchMount(old, child));
    } else {
      next.push(mountVNode(child, parent, before));
    }
  }

  for (const leftover of keyed.values()) {
    unmountMount(leftover);
  }
  for (const leftover of unkeyed) {
    unmountMount(leftover);
  }

  placeMounts(parent, next, before);
  return next;
};

const createTextMount = (value: string | number, parent: Node, before: Node | null): TextMount => {
  const text = String(value);
  const node = document.createTextNode(text);
  parent.insertBefore(node, before);
  return { kind: "text", parent, node, value: text };
};

const createEmptyMount = (parent: Node, before: Node | null): EmptyMount => {
  const node = document.createComment("$");
  parent.insertBefore(node, before);
  return { kind: "empty", parent, node };
};

const createFragmentMount = (
  children: Child[],
  parent: Node,
  before: Node | null,
  key: unknown,
): FragmentMount => {
  const start = document.createComment("[");
  const end = document.createComment("]");
  parent.insertBefore(start, before);
  parent.insertBefore(end, before);
  const mount: FragmentMount = {
    kind: "fragment",
    parent,
    key,
    start,
    end,
    children: [],
  };
  for (const child of children) {
    mount.children.push(mountVNode(child, parent, end));
  }
  return mount;
};

const createElementMount = (
  vnode: VNodeObject,
  parent: Node,
  before: Node | null,
): ElementMount => {
  const tag = vnode.tag as string;
  const node = document.createElement(tag);
  parent.insertBefore(node, before);
  const mount: ElementMount = {
    kind: "element",
    parent,
    node,
    tag,
    key: getKey(vnode),
    children: [],
    props: {},
    listeners: new Map(),
    hasInnerHTML: false,
  };
  updateElementProps(mount, vnode.props);
  if (!isVoidElement(tag) && !mount.hasInnerHTML) {
    for (const child of getChildren(vnode)) {
      mount.children.push(mountVNode(child, node, null));
    }
  }
  return mount;
};

const createComponentInstance = (vnode: VNodeObject, tag: Function): ComponentInstance => {
  const component = tag as Component<AnyProps>;
  const contextValues = new Map<HandleContext<unknown>, unknown>();
  const connected = new AbortController();
  const updateController = new AbortController();
  const props = getProps(vnode) as AnyProps;

  const instance = {
    tag,
    component,
    handle: undefined as unknown as Handle<AnyProps>,
    render: undefined as unknown as () => Child,
    phase: "setup",
    committed: false,
    removed: false,
    connected,
    updateController,
    pendingTasks: [],
    currentTasks: [],
    pendingUpdates: [],
    contextValues,
    contextSnapshot: snapshotContext(),
  } as ComponentInstance;

  const requestUpdate = (): Promise<AbortSignal> => {
    if (instance.removed) {
      return Promise.resolve(AbortSignal.abort());
    }
    if (instance.phase === "setup") {
      console.warn(
        `Ignored handle.update() while ${componentName(tag)} is running its setup function. The initial render includes setup changes.`,
      );
      return new Promise<AbortSignal>((resolve) => {
        instance.pendingUpdates.push(resolve);
      });
    }
    if (instance.phase === "render") {
      throw new Error(
        `Cannot call handle.update() while ${componentName(tag)} is rendering. Call it from an event handler or handle.queueTask() instead.`,
      );
    }
    if (!instance.committed || !instance.mount) {
      throw new Error(
        `Cannot call handle.update() before ${componentName(tag)}'s initial render commits. Call it from an event handler or handle.queueTask() instead.`,
      );
    }
    return new Promise<AbortSignal>((resolve) => {
      instance.pendingUpdates.push(resolve);
      schedule(instance.mount as ComponentMount);
    });
  };

  const handle: Handle<AnyProps> = {
    id: nextComponentId(),
    props,
    get signal() {
      return connected.signal;
    },
    context: {
      set(context, value) {
        contextValues.set(context as HandleContext<unknown>, value);
      },
      get(context) {
        return getContextValue(instance.contextSnapshot, context);
      },
    },
    update() {
      return requestUpdate();
    },
    queueTask(task) {
      if (instance.removed) {
        return;
      }
      if (instance.phase === "idle") {
        instance.pendingTasks.push(task);
      } else {
        instance.currentTasks.push(task);
      }
    },
  };

  instance.handle = handle;
  return instance;
};

const resolvePending = (instance: ComponentInstance, signal: AbortSignal): void => {
  const pending = instance.pendingUpdates.splice(0);
  for (const resolve of pending) {
    resolve(signal);
  }
};

const commit = (instance: ComponentInstance): void => {
  instance.committed = true;
  const signal = instance.updateController.signal;
  resolvePending(instance, signal);
  const tasks = instance.currentTasks;
  queueMicrotask(() => {
    if (!instance.removed) {
      runTasks(tasks.splice(0), signal);
    }
  });
};

const createComponentMount = (
  vnode: VNodeObject,
  parent: Node,
  before: Node | null,
): ComponentMount => {
  const tag = vnode.tag as Function;
  const instance = createComponentInstance(vnode, tag);

  const mount: ComponentMount = {
    kind: "component",
    parent,
    tag,
    key: getKey(vnode),
    instance,
    output: undefined as unknown as Mount,
    vnode,
  };
  instance.mount = mount;

  let pushed = false;
  try {
    instance.contextSnapshot = snapshotContext();
    instance.phase = "setup";
    const render = instance.component(instance.handle);
    if (typeof render !== "function") {
      throw new Error(
        `${componentName(tag)} must return a render function, received ${typeof render}`,
      );
    }
    instance.render = render;
    instance.phase = "render";
    instance.updateController = new AbortController();
    pushContext(instance.contextValues);
    pushed = true;
    try {
      const output = instance.render();
      mount.output = mountVNode(output, parent, before);
    } finally {
      popContext();
      pushed = false;
    }
    instance.phase = "idle";
    commit(instance);
    return mount;
  } catch (error) {
    if (pushed) {
      popContext();
    }
    instance.removed = true;
    instance.connected.abort();
    instance.updateController.abort();
    const aborted = AbortSignal.abort();
    resolvePending(instance, aborted);
    runTasks(instance.currentTasks.splice(0), aborted);
    runTasks(instance.pendingTasks.splice(0), aborted);
    if (mount.output) {
      unmountMount(mount.output);
    }
    throw error;
  }
};

const mountVNode = (vnode: VNode, parent: Node, before: Node | null): Mount => {
  if (isText(vnode)) {
    return createTextMount(vnode, parent, before);
  }
  if (isEmpty(vnode)) {
    return createEmptyMount(parent, before);
  }
  if (isPromiseLike(vnode)) {
    throw new Error("hono-handle does not support async render results. Return JSX synchronously.");
  }
  if (Array.isArray(vnode)) {
    return createFragmentMount(vnode, parent, before, undefined);
  }
  if (!isVNode(vnode)) {
    return createTextMount(valueToString(vnode), parent, before);
  }
  if (isFragmentVNode(vnode)) {
    return createFragmentMount(getChildren(vnode), parent, before, getKey(vnode));
  }
  if (typeof vnode.tag === "string") {
    return createElementMount(vnode, parent, before);
  }
  if (typeof vnode.tag === "function") {
    return createComponentMount(vnode, parent, before);
  }
  throw new Error(`Unsupported JSX tag: ${String(vnode.tag)}`);
};

const patchElement = (mount: ElementMount, vnode: VNodeObject): void => {
  updateElementProps(mount, vnode.props);
  if (mount.hasInnerHTML) {
    for (const child of mount.children.splice(0)) {
      unmountMount(child);
    }
    return;
  }
  mount.children = patchChildren(mount.node, null, mount.children, getChildren(vnode));
};

const updateComponent = (mount: ComponentMount): void => {
  const instance = mount.instance;
  if (instance.removed) {
    return;
  }
  instance.phase = "render";
  instance.currentTasks = instance.pendingTasks.splice(0);
  instance.updateController.abort();
  instance.updateController = new AbortController();
  instance.contextSnapshot = snapshotContext();
  pushContext(instance.contextValues);
  try {
    const output = instance.render();
    mount.output = patchMount(mount.output, output);
    instance.phase = "idle";
  } catch (error) {
    const aborted = AbortSignal.abort();
    resolvePending(instance, aborted);
    runTasks(instance.currentTasks.splice(0), aborted);
    throw error;
  } finally {
    instance.phase = "idle";
    popContext();
  }
  commit(instance);
};

const patchMount = (mount: Mount, vnode: VNode): Mount => {
  if (!isCompatible(mount, vnode)) {
    const before = getNodes(mount)[0];
    const next = mountVNode(vnode, mount.parent, before);
    unmountMount(mount);
    return next;
  }

  if (isText(vnode)) {
    const text = mount as TextMount;
    const nextValue = String(vnode);
    if (text.value !== nextValue) {
      text.value = nextValue;
      text.node.data = nextValue;
    }
    return text;
  }
  if (isEmpty(vnode)) {
    return mount as EmptyMount;
  }
  if (Array.isArray(vnode)) {
    const fragment = mount as FragmentMount;
    fragment.children = patchChildren(fragment.parent, fragment.end, fragment.children, vnode);
    return fragment;
  }
  if (!isVNode(vnode)) {
    return mount;
  }
  if (isFragmentVNode(vnode)) {
    const fragment = mount as FragmentMount;
    fragment.children = patchChildren(
      fragment.parent,
      fragment.end,
      fragment.children,
      getChildren(vnode),
    );
    return fragment;
  }
  if (typeof vnode.tag === "string") {
    const element = mount as ElementMount;
    patchElement(element, vnode);
    return element;
  }
  if (typeof vnode.tag === "function") {
    const component = mount as ComponentMount;
    component.vnode = vnode;
    syncProps(component.instance.handle.props, getProps(vnode));
    updateComponent(component);
    return component;
  }
  return mount;
};

const unmountComponent = (mount: ComponentMount): void => {
  const instance = mount.instance;
  if (!instance.removed) {
    instance.removed = true;
    instance.connected.abort();
    instance.updateController.abort();
    const aborted = AbortSignal.abort();
    resolvePending(instance, aborted);
    runTasks(instance.currentTasks.splice(0), aborted);
    runTasks(instance.pendingTasks.splice(0), aborted);
  }
  unmountMount(mount.output);
};

const unmountMount = (mount: Mount): void => {
  switch (mount.kind) {
    case "text":
    case "empty":
      mount.node.remove();
      return;
    case "element": {
      clearRef(mount);
      for (const [key, handler] of mount.listeners) {
        const spec = getEventSpec(key);
        if (spec) {
          mount.node.removeEventListener(spec.type, handler, spec.capture);
        }
      }
      for (const child of mount.children) {
        unmountMount(child);
      }
      mount.node.remove();
      return;
    }
    case "component":
      unmountComponent(mount);
      return;
    case "fragment":
      for (const child of mount.children) {
        unmountMount(child);
      }
      mount.start.remove();
      mount.end.remove();
      return;
  }
};

const dirty = new Set<ComponentMount>();
let flushScheduled = false;

const flushDirty = (): void => {
  flushScheduled = false;
  while (dirty.size > 0) {
    const mounts = [...dirty];
    dirty.clear();
    for (const mount of mounts) {
      if (!mount.instance.removed) {
        try {
          updateComponent(mount);
        } catch (error) {
          reportError(error);
        }
      }
    }
  }
};

const schedule = (mount: ComponentMount): void => {
  dirty.add(mount);
  if (flushScheduled) {
    return;
  }
  flushScheduled = true;
  queueMicrotask(flushDirty);
};

type HydrationCursor = { node: Node | null };

const advanceCursor = (cursor: HydrationCursor): void => {
  cursor.node = cursor.node?.nextSibling ?? null;
};

const isComment = (node: Node | null, data: string): node is Comment =>
  node != null && node.nodeType === Node.COMMENT_NODE && (node as Comment).data === data;

const hydrateTextMount = (
  value: string | number,
  parent: Node,
  cursor: HydrationCursor,
): TextMount => {
  const text = String(value);
  if (cursor.node?.nodeType === Node.TEXT_NODE) {
    const node = cursor.node as Text;
    if (node.data !== text) {
      node.data = text;
    }
    advanceCursor(cursor);
    return { kind: "text", parent, node, value: text };
  }
  const node = document.createTextNode(text);
  parent.insertBefore(node, cursor.node);
  return { kind: "text", parent, node, value: text };
};

const hydrateEmptyMount = (parent: Node, cursor: HydrationCursor): EmptyMount => {
  if (isComment(cursor.node, "$")) {
    const node = cursor.node;
    advanceCursor(cursor);
    return { kind: "empty", parent, node };
  }
  const node = document.createComment("$");
  parent.insertBefore(node, cursor.node);
  return { kind: "empty", parent, node };
};

const hydrateFragmentMount = (
  children: Child[],
  parent: Node,
  cursor: HydrationCursor,
  key: unknown,
): FragmentMount => {
  let start: Comment;
  if (isComment(cursor.node, "[")) {
    start = cursor.node;
    advanceCursor(cursor);
  } else {
    start = document.createComment("[");
    parent.insertBefore(start, cursor.node);
  }

  const mount: FragmentMount = {
    kind: "fragment",
    parent,
    key,
    start,
    end: undefined as unknown as Comment,
    children: [],
  };
  for (const child of children) {
    mount.children.push(hydrateVNode(child, parent, cursor));
  }

  if (isComment(cursor.node, "]")) {
    mount.end = cursor.node;
    advanceCursor(cursor);
  } else {
    mount.end = document.createComment("]");
    parent.insertBefore(mount.end, cursor.node);
  }
  return mount;
};

const hydrateElementMount = (
  vnode: VNodeObject,
  parent: Node,
  cursor: HydrationCursor,
): ElementMount => {
  const tag = vnode.tag as string;
  let node = cursor.node;
  if (node?.nodeType === Node.ELEMENT_NODE && (node as Element).tagName.toLowerCase() === tag) {
    advanceCursor(cursor);
  } else {
    const created = document.createElement(tag);
    if (node) {
      parent.replaceChild(created, node);
    } else {
      parent.appendChild(created);
    }
    cursor.node = created.nextSibling;
    node = created;
  }

  const mount: ElementMount = {
    kind: "element",
    parent,
    node: node as Element,
    tag,
    key: getKey(vnode),
    children: [],
    props: {},
    listeners: new Map(),
    hasInnerHTML: false,
  };
  updateElementProps(mount, vnode.props);
  if (!isVoidElement(tag) && !mount.hasInnerHTML) {
    const childCursor: HydrationCursor = { node: mount.node.firstChild };
    for (const child of getChildren(vnode)) {
      mount.children.push(hydrateVNode(child, mount.node, childCursor));
    }
    while (childCursor.node) {
      const current = childCursor.node;
      const next = current.nextSibling;
      current.parentNode?.removeChild(current);
      childCursor.node = next;
    }
  }
  return mount;
};

const hydrateComponentMount = (
  vnode: VNodeObject,
  parent: Node,
  cursor: HydrationCursor,
): ComponentMount => {
  const tag = vnode.tag as Function;
  const instance = createComponentInstance(vnode, tag);
  const mount: ComponentMount = {
    kind: "component",
    parent,
    tag,
    key: getKey(vnode),
    instance,
    output: undefined as unknown as Mount,
    vnode,
  };
  instance.mount = mount;

  let pushed = false;
  try {
    instance.contextSnapshot = snapshotContext();
    instance.phase = "setup";
    const render = instance.component(instance.handle);
    if (typeof render !== "function") {
      throw new Error(
        `${componentName(tag)} must return a render function, received ${typeof render}`,
      );
    }
    instance.render = render;
    instance.phase = "render";
    instance.updateController = new AbortController();
    pushContext(instance.contextValues);
    pushed = true;
    try {
      mount.output = hydrateVNode(render(), parent, cursor);
    } finally {
      popContext();
      pushed = false;
    }
    instance.phase = "idle";
    commit(instance);
    return mount;
  } catch (error) {
    if (pushed) {
      popContext();
    }
    instance.removed = true;
    instance.connected.abort();
    instance.updateController.abort();
    const aborted = AbortSignal.abort();
    resolvePending(instance, aborted);
    runTasks(instance.currentTasks.splice(0), aborted);
    runTasks(instance.pendingTasks.splice(0), aborted);
    if (mount.output) {
      unmountMount(mount.output);
    }
    throw error;
  }
};

const hydrateVNode = (vnode: VNode, parent: Node, cursor: HydrationCursor): Mount => {
  if (isText(vnode)) {
    return hydrateTextMount(vnode, parent, cursor);
  }
  if (isEmpty(vnode)) {
    return hydrateEmptyMount(parent, cursor);
  }
  if (isPromiseLike(vnode)) {
    throw new Error("hono-handle does not support async render results. Return JSX synchronously.");
  }
  if (Array.isArray(vnode)) {
    return hydrateFragmentMount(vnode, parent, cursor, undefined);
  }
  if (!isVNode(vnode)) {
    return hydrateTextMount(valueToString(vnode), parent, cursor);
  }
  if (isFragmentVNode(vnode)) {
    return hydrateFragmentMount(getChildren(vnode), parent, cursor, getKey(vnode));
  }
  if (typeof vnode.tag === "string") {
    return hydrateElementMount(vnode, parent, cursor);
  }
  if (typeof vnode.tag === "function") {
    return hydrateComponentMount(vnode, parent, cursor);
  }
  throw new Error(`Unsupported JSX tag: ${String(vnode.tag)}`);
};

const roots = new WeakMap<Container, Root>();

const createRootInternal = (container: Container, options?: RootOptions): Root => {
  const hydrate = options?.hydrate === true;
  const unknownOptions = options ? Object.keys(options).filter((key) => key !== "hydrate") : [];
  if (unknownOptions.length > 0) {
    console.warn("hono-handle createRoot options are not supported");
  }
  let tree: Mount | undefined;
  let shouldHydrate = hydrate;

  const root: Root = {
    render(children: Child) {
      if (tree) {
        tree = patchMount(tree, children);
      } else if (shouldHydrate) {
        shouldHydrate = false;
        const cursor: HydrationCursor = { node: container.firstChild };
        tree = hydrateVNode(children, container, cursor);
        while (cursor.node) {
          const current = cursor.node;
          const next = current.nextSibling;
          current.parentNode?.removeChild(current);
          cursor.node = next;
        }
      } else {
        container.replaceChildren();
        tree = mountVNode(children, container, null);
      }
    },
    unmount() {
      if (tree) {
        unmountMount(tree);
        tree = undefined;
      }
      roots.delete(container);
    },
  };

  roots.set(container, root);
  return root;
};

/**
 * Create a root that can render a tree repeatedly while preserving
 * component instances.
 */
export const createRoot = (container: Container, options?: RootOptions): Root =>
  createRootInternal(container, options);

/**
 * Mount a tree, or update the tree previously rendered into the container.
 *
 * Repeated calls reuse the same root and component instances.
 */
export const render = (children: Child, container: Container): Root => {
  let root = roots.get(container);
  if (!root) {
    root = createRootInternal(container);
  }
  root.render(children);
  return root;
};

/**
 * Hydrate server-rendered markup. The existing DOM nodes are reused.
 */
export const hydrateRoot = (children: Child, container: Container): Root => {
  let root = roots.get(container);
  if (!root) {
    root = createRootInternal(container, { hydrate: true });
  }
  root.render(children);
  return root;
};

/**
 * Hydrate server-rendered markup. Alias for `hydrateRoot(children, container)`.
 */
export const hydrate = hydrateRoot;

/**
 * Unmount a tree rendered into the container.
 */
export const unmount = (container: Container): void => {
  roots.get(container)?.unmount();
};
