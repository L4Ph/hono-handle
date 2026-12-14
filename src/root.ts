import type { Child } from "hono/jsx";
import { createRoot as honoCreateRoot } from "hono/jsx/dom/client";
import type { Root, RootOptions } from "hono/jsx/dom/client";

type Container = HTMLElement | DocumentFragment;

const roots = new WeakMap<Container, Root>();

const manageRoot = (container: Container, root: Root): Root => {
  const unmount = root.unmount.bind(root);
  root.unmount = () => {
    roots.delete(container);
    unmount();
  };
  return root;
};

/**
 * Create a root that can render a tree repeatedly while preserving
 * component instances.
 */
export const createRoot = (container: Container, options?: RootOptions): Root =>
  manageRoot(container, honoCreateRoot(container, options));

/**
 * Mount a tree, or update the tree previously rendered into the container.
 *
 * Unlike `hono/jsx/dom`'s `render()`, repeated calls reuse the same root
 * and component instances.
 */
export const render = (children: Child, container: Container): Root => {
  let root = roots.get(container);
  if (!root) {
    root = createRoot(container);
    roots.set(container, root);
  }
  root.render(children);
  return root;
};

/**
 * Unmount a tree rendered with `render()`.
 */
export const unmount = (container: Container): void => {
  const root = roots.get(container);
  if (!root) {
    return;
  }
  roots.delete(container);
  root.unmount();
};

export type { Root, RootOptions };
