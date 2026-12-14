/** @jsxImportSource hono-handle */
import type { Component, Handle } from "hono-handle";
import { describe, expect, test } from "vitest";
import { render } from "hono-handle";

const flush = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};

const click = (container: ParentNode, selector: string): void => {
  const element = container.querySelector(selector);
  if (!element) {
    throw new Error(`Element not found: ${selector}`);
  }
  element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
};

describe("handle.queueTask", () => {
  test("runs tasks after the commit and exposes the committed DOM", async () => {
    const events: string[] = [];
    let taskSignal: AbortSignal | undefined;
    const container = document.createElement("div");
    const App: Component = (handle: Handle<{}>) => {
      handle.queueTask((signal) => {
        taskSignal = signal;
        events.push(`task:${container.textContent}`);
      });
      return () => {
        events.push("render");
        return <p>ready</p>;
      };
    };

    render(<App />, container);
    await flush();

    expect(events).toEqual(["render", "task:ready"]);
    expect(taskSignal?.aborted).toBe(false);
  });

  test("aborts a task signal on the next render", async () => {
    const signals: AbortSignal[] = [];
    const App: Component<{ value: number }> = (handle: Handle<{ value: number }>) => {
      return () => {
        handle.queueTask((signal) => {
          signals.push(signal);
        });
        return <p>{handle.props.value}</p>;
      };
    };
    const container = document.createElement("div");
    const root = render(<App value={0} />, container);
    await flush();

    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);

    root.render(<App value={1} />);
    await flush();

    expect(signals).toHaveLength(2);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
  });

  test("keeps each render's task signal for the render that queued it", async () => {
    const runs: Array<{ value: number; aborted: boolean; signal: AbortSignal }> = [];
    const App: Component<{ value: number }> = (handle: Handle<{ value: number }>) => {
      return () => {
        const value = handle.props.value;
        handle.queueTask((signal) => {
          runs.push({ value, aborted: signal.aborted, signal });
        });
        return <p>{value}</p>;
      };
    };
    const container = document.createElement("div");
    const root = render(<App value={0} />, container);
    await flush();

    root.render(<App value={1} />);
    await flush();

    expect(runs).toHaveLength(2);
    expect(runs[0].value).toBe(0);
    expect(runs[0].aborted).toBe(false);
    expect(runs[0].signal.aborted).toBe(true);
    expect(runs[1].value).toBe(1);
    expect(runs[1].aborted).toBe(false);
  });

  test("runs tasks queued from event handlers after the next commit", async () => {
    let taskHtml: string | undefined;
    const container = document.createElement("div");
    const App: Component = (handle: Handle<{}>) => {
      return () => (
        <button
          onClick={() => {
            handle.queueTask(() => {
              taskHtml = container.innerHTML;
            });
            handle.update();
          }}
        >
          click
        </button>
      );
    };
    render(<App />, container);

    click(container, "button");
    await flush();

    expect(taskHtml).toBe("<button>click</button>");
  });

  test("flushes remaining tasks with an aborted signal on unmount", async () => {
    let taskSignal: AbortSignal | undefined;
    let queue: (() => void) | undefined;
    const App: Component = (handle: Handle<{}>) => {
      queue = () => {
        handle.queueTask((signal) => {
          taskSignal = signal;
        });
      };
      return () => <p>bye</p>;
    };
    const container = document.createElement("div");
    const root = render(<App />, container);

    queue?.();
    root.unmount();
    await flush();

    expect(taskSignal?.aborted).toBe(true);
  });
});
