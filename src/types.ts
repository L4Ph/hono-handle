import type { Child } from "hono/jsx";

/**
 * A task queued with `handle.queueTask()`.
 *
 * The task receives a signal that is aborted when the component renders
 * again or is removed.
 */
export type Task = (signal: AbortSignal) => void;

/**
 * A context key created with `createHandleContext()`.
 */
export interface HandleContext<T> {
  readonly key: symbol;
  readonly defaultValue: T;
  readonly name: string;
}

/**
 * Read and write values in the handle context tree.
 */
export interface HandleContextAccessor {
  set<T>(context: HandleContext<T>, value: T): void;
  get<T>(context: HandleContext<T>): T;
}

/**
 * The control surface passed to a component's setup function.
 */
export interface Handle<P = {}> {
  /**
   * A stable id for this component instance.
   */
  readonly id: string;
  /**
   * The current props. The object identity is stable; its values are
   * replaced before each render.
   */
  readonly props: P;
  /**
   * Aborted when the component is removed.
   */
  readonly signal: AbortSignal;
  /**
   * Read and write handle contexts.
   */
  readonly context: HandleContextAccessor;
  /**
   * Schedule a render. The promise resolves with a signal after the update
   * commits. The signal is aborted on the next render or when the component
   * is removed.
   *
   * Throws while the component is rendering or before the initial commit.
   */
  update(): Promise<AbortSignal>;
  /**
   * Run a task after the next commit. The task receives a signal aborted
   * on the next render or when the component is removed.
   */
  queueTask(task: Task): void;
}

/**
 * A component's render function.
 */
export type RenderFunction = () => Child;

/**
 * A component. Setup runs once per instance and returns the render function.
 */
export type Component<P = {}> = (handle: Handle<P>) => RenderFunction;

/**
 * A mounted tree returned by `createRoot()`.
 */
export interface Root {
  render(children: Child): void;
  unmount(): void;
}

/**
 * Options for `createRoot()`.
 */
export type RootOptions = {
  /**
   * Hydrate existing server-rendered markup instead of clearing the
   * container on the first render.
   */
  hydrate?: boolean;
};
