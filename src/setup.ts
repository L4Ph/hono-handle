import { jsx, useContext, useId, useLayoutEffect, useRef, useState } from "hono/jsx";
import type { Child, FC } from "hono/jsx";
import { getContextValue, HandleContextRoot, type HandleContextMap } from "./internal/context.js";
import { isServer } from "./internal/mode.js";
import type { Handle, HandleContext, Task } from "./types.js";

type Phase = "setup" | "render" | "idle";

type AnyHandleContext = HandleContext<unknown>;

type Instance<P> = {
  handle: Handle<P>;
  render: () => Child;
  contextValues: Map<AnyHandleContext, unknown>;
  contextSnapshot: HandleContextMap;
  pendingTasks: Task[];
  currentTasks: Task[];
  pendingUpdates: Array<(signal: AbortSignal) => void>;
  phase: Phase;
  committed: boolean;
  removed: boolean;
  connected: AbortController;
  renderController: AbortController;
  forceUpdate: () => void;
  setProps: (props: P) => void;
};

const syncProps = <P extends {}>(target: P, next: P): void => {
  for (const key of Reflect.ownKeys(target)) {
    if (!Object.prototype.hasOwnProperty.call(next, key)) {
      delete (target as Record<PropertyKey, unknown>)[key];
    }
  }
  Object.assign(target, next);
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

const resolvePendingUpdates = <P>(instance: Instance<P>, signal: AbortSignal): void => {
  const pending = instance.pendingUpdates.splice(0);
  for (const resolve of pending) {
    resolve(signal);
  }
};

const wrapContext = (
  parentContexts: HandleContextMap,
  contextValues: Map<AnyHandleContext, unknown>,
  output: Child,
): Child => {
  let merged: HandleContextMap = parentContexts;
  if (contextValues.size > 0) {
    const next = new Map(parentContexts);
    for (const [context, value] of contextValues) {
      next.set(context, value);
    }
    merged = next;
  }
  // Always add the provider so adding context later does not change the
  // shape of the tree and remount the children.
  return jsx(HandleContextRoot.Provider, { value: merged }, output);
};

const renderOnServer = <P extends {}>(
  setupFn: (handle: Handle<P>) => () => Child,
  props: P,
  id: string,
  parentContexts: HandleContextMap,
): Child => {
  const contextValues = new Map<AnyHandleContext, unknown>();
  const controller = new AbortController();
  const propsObject = { ...props } as P;

  const handle: Handle<P> = {
    id,
    props: propsObject,
    signal: controller.signal,
    context: {
      set(context, value) {
        contextValues.set(context as AnyHandleContext, value);
      },
      get(context) {
        return getContextValue(parentContexts, context);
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

  const render = setupFn(handle);
  return wrapContext(parentContexts, contextValues, render());
};

/**
 * Create a component whose setup function runs once per instance.
 *
 * The setup function receives a handle and returns a render function.
 * State lives in the setup closure; call `handle.update()` when the UI
 * should render again.
 */
export const setup = <P extends {} = {}>(setupFn: (handle: Handle<P>) => () => Child): FC<P> => {
  const name = setupFn.name || "Anonymous";

  const Component: FC<P> = (props) => {
    const ref = useRef<Instance<P> | undefined>(undefined);
    const [, forceUpdate] = useState(0);
    const id = useId();
    const parentContexts = useContext(HandleContextRoot);

    useLayoutEffect(() => {
      const instance = ref.current;
      if (!instance || instance.removed) {
        return;
      }
      instance.committed = true;
      const signal = instance.renderController.signal;
      const tasks = instance.currentTasks;
      resolvePendingUpdates(instance, signal);
      // Hono applies the initial render to a DocumentFragment and only then
      // inserts it into the container. Defer tasks so they observe the real
      // committed DOM.
      queueMicrotask(() => {
        if (instance.removed) {
          return;
        }
        runTasks(tasks.splice(0), signal);
      });
    });

    useLayoutEffect(() => {
      return () => {
        const instance = ref.current;
        if (!instance || instance.removed) {
          return;
        }
        instance.removed = true;
        instance.connected.abort();
        instance.renderController.abort();
        const aborted = AbortSignal.abort();
        resolvePendingUpdates(instance, aborted);
        runTasks(instance.currentTasks.splice(0), aborted);
        runTasks(instance.pendingTasks.splice(0), aborted);
      };
    }, []);

    if (isServer()) {
      return renderOnServer(setupFn, props, id, parentContexts);
    }

    let instance = ref.current;
    if (!instance) {
      const connected = new AbortController();
      const contextValues = new Map<AnyHandleContext, unknown>();
      const pendingTasks: Task[] = [];
      const currentTasks: Task[] = [];
      const pendingUpdates: Array<(signal: AbortSignal) => void> = [];
      const renderController = new AbortController();
      const propsObject = { ...props } as P;

      const created: Instance<P> = {
        handle: undefined as unknown as Handle<P>,
        render: undefined as unknown as () => Child,
        contextValues,
        contextSnapshot: parentContexts,
        pendingTasks,
        currentTasks,
        pendingUpdates,
        phase: "setup",
        committed: false,
        removed: false,
        connected,
        renderController,
        forceUpdate: () => {
          forceUpdate((version) => version + 1);
        },
        setProps: (next) => {
          syncProps(propsObject, next);
        },
      };

      const handle: Handle<P> = {
        id,
        props: propsObject,
        get signal() {
          return connected.signal;
        },
        context: {
          set(context, value) {
            contextValues.set(context as AnyHandleContext, value);
          },
          get(context) {
            return getContextValue(created.contextSnapshot, context);
          },
        },
        update() {
          if (created.removed) {
            return Promise.resolve(AbortSignal.abort());
          }
          if (isServer()) {
            throw new Error(
              "handle.update() cannot be called during server rendering. Move browser-only work into an event handler or handle.queueTask().",
            );
          }
          if (created.phase === "setup") {
            console.warn(
              `Ignored handle.update() while ${name} is running its setup function. The initial render includes setup changes.`,
            );
            return new Promise<AbortSignal>((resolve) => {
              created.pendingUpdates.push(resolve);
            });
          }
          if (created.phase === "render") {
            throw new Error(
              `Cannot call handle.update() while ${name} is rendering. Call it from an event handler or handle.queueTask() instead.`,
            );
          }
          if (!created.committed) {
            throw new Error(
              `Cannot call handle.update() before ${name}'s initial render commits. Call it from an event handler or handle.queueTask() instead.`,
            );
          }
          return new Promise<AbortSignal>((resolve) => {
            created.pendingUpdates.push(resolve);
            created.forceUpdate();
          });
        },
        queueTask(task) {
          if (created.removed) {
            return;
          }
          if (created.phase === "render") {
            created.currentTasks.push(task);
          } else {
            created.pendingTasks.push(task);
          }
        },
      };

      created.handle = handle;
      try {
        created.render = setupFn(handle);
      } catch (error) {
        const aborted = AbortSignal.abort();
        resolvePendingUpdates(created, aborted);
        runTasks(created.pendingTasks.splice(0), aborted);
        throw error;
      }
      created.phase = "idle";
      ref.current = created;
      instance = created;
    } else {
      instance.setProps(props);
    }

    instance.contextSnapshot = parentContexts;
    instance.phase = "render";
    instance.currentTasks = instance.pendingTasks.splice(0);
    instance.renderController.abort();
    instance.renderController = new AbortController();

    let output: Child;
    try {
      output = instance.render();
    } catch (error) {
      const aborted = AbortSignal.abort();
      resolvePendingUpdates(instance, aborted);
      runTasks(instance.currentTasks.splice(0), aborted);
      throw error;
    } finally {
      instance.phase = "idle";
    }
    return wrapContext(parentContexts, instance.contextValues, output);
  };

  Component.displayName = name;
  return Component;
};
