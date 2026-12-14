import type { Child } from "hono/jsx";
import type { JSX as HonoJSX } from "hono/jsx/jsx-runtime";
import type { Component, Handle, RenderFunction } from "./types.js";

type VNode = {
  tag: string | Component<any>;
  props: Record<string, unknown>;
  key?: unknown;
  children: Child[];
  type: string | Component<any>;
};

const createVNode = (
  tag: string | Component<any>,
  props: Record<string, unknown> | null,
  key?: unknown,
): VNode => {
  const source = props ?? {};
  const { key: propKey, ...rest } = source;
  const children = rest.children;
  return {
    tag,
    props: rest,
    key: key ?? propKey,
    children:
      children == null ? [] : Array.isArray(children) ? (children as Child[]) : [children as Child],
    type: tag,
  };
};

export const Fragment = "";

export const jsx = (
  tag: string | Component<any>,
  props: Record<string, unknown> | null,
  key?: unknown,
): Child => createVNode(tag, props, key) as unknown as Child;

export const jsxs = jsx;

export namespace JSX {
  export type Element = Child;
  export interface IntrinsicElements extends HonoJSX.IntrinsicElements {}
  export interface IntrinsicAttributes extends HonoJSX.IntrinsicAttributes {}
  export interface ElementChildrenAttribute {
    children: Child;
  }
  export type ElementType = keyof IntrinsicElements | ((handle: Handle<any>) => RenderFunction);
  export type LibraryManagedAttributes<C, P> = C extends (
    handle: Handle<infer Props>,
  ) => RenderFunction
    ? Props
    : P;
}
