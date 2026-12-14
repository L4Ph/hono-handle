type AnyComponent = Function;

export type ContextMap = ReadonlyMap<AnyComponent, unknown>;

const stack: Array<Map<AnyComponent, unknown>> = [];

/**
 * Build the context values visible to a component from its ancestors.
 * Later frames (nearer providers) override earlier ones.
 */
export const snapshotContext = (): ContextMap => {
  const snapshot = new Map<AnyComponent, unknown>();
  for (const frame of stack) {
    for (const [component, value] of frame) {
      snapshot.set(component, value);
    }
  }
  return snapshot;
};

export const pushContext = (values: Map<AnyComponent, unknown>): void => {
  stack.push(values);
};

export const popContext = (): void => {
  stack.pop();
};

export const getContextValue = <T>(snapshot: ContextMap, component: AnyComponent): T | undefined =>
  snapshot.get(component) as T | undefined;
