import type { Child } from "hono/jsx";

export type VNodeObject = {
  tag: string | Function | null | undefined;
  props: Record<string, unknown>;
  key?: unknown;
  children?: Child[];
};

export const isVNode = (value: unknown): value is VNodeObject =>
  typeof value === "object" &&
  value !== null &&
  "tag" in value &&
  "props" in value &&
  typeof (value as { props: unknown }).props === "object" &&
  (value as { props: unknown }).props !== null;

export const isText = (value: unknown): value is string | number =>
  typeof value === "string" || typeof value === "number";

export const isEmpty = (value: unknown): value is null | undefined | boolean =>
  value == null || typeof value === "boolean";

export const isFragmentVNode = (vnode: VNodeObject): boolean =>
  vnode.tag === "" || vnode.tag == null;

export const isPromiseLike = (value: unknown): value is PromiseLike<unknown> =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { then?: unknown }).then === "function";

export const getKey = (value: unknown): unknown => (isVNode(value) ? value.key : undefined);

export const getChildren = (vnode: VNodeObject): Child[] => {
  if (Array.isArray(vnode.children)) {
    return vnode.children;
  }
  const children = vnode.props.children;
  if (children == null) {
    return [];
  }
  return Array.isArray(children) ? (children as Child[]) : [children as Child];
};

export const getProps = (vnode: VNodeObject): Record<string, unknown> => {
  const props = { ...vnode.props };
  const children = getChildren(vnode);
  if (children.length > 0) {
    props.children = children.length === 1 ? children[0] : children;
  }
  return props;
};
