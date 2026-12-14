import type { Child, FC } from "hono/jsx";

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
 * The control surface passed to a setup function.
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
   * Schedule a render.
   *
   * Throws during server rendering and while the component is rendering.
   */
  update(): void;
  /**
   * Schedule a render and resolve after it commits. The signal is aborted
   * on the next render or when the component is removed.
   *
   * Throws during server rendering and while the component is rendering.
   */
  updateAsync(): Promise<AbortSignal>;
  /**
   * Run a task after the next commit. The task receives a signal aborted
   * on the next render or when the component is removed.
   */
  queueTask(task: Task): void;
}

/**
 * The function passed to `setup()`.
 */
export type SetupFunction<P = {}> = (handle: Handle<P>) => () => Child;

/**
 * A component created by `setup()`.
 */
export type SetupComponent<P = {}> = FC<P>;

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
export type RootOptions = Record<string, never>;
