/** @jsxImportSource hono/jsx */
import { describe, expect, test } from "vite-plus/test";
import { flushSync } from "hono/jsx/dom";
import { render, setup } from "../src/index.ts";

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
    const App = setup((handle) => {
      handle.queueTask((signal) => {
        taskSignal = signal;
        events.push(`task:${container.textContent}`);
      });
      return () => {
        events.push("render");
        return <p>ready</p>;
      };
    });

    render(<App />, container);
    await flush();

    expect(events).toEqual(["render", "task:ready"]);
    expect(taskSignal?.aborted).toBe(false);
  });

  test("aborts a task signal on the next render", async () => {
    const signals: AbortSignal[] = [];
    const App = setup<{ value: number }>((handle) => {
      return () => {
        handle.queueTask((signal) => {
          signals.push(signal);
        });
        return <p>{handle.props.value}</p>;
      };
    });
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

  test("does not flush a later render's tasks with an older signal", async () => {
    const events: string[] = [];
    const App = setup<{ value: number }>((handle) => {
      return () => {
        const value = handle.props.value;
        handle.queueTask((signal) => {
          events.push(`${value}:${signal.aborted}`);
        });
        return <p>{value}</p>;
      };
    });
    const container = document.createElement("div");
    const root = render(<App value={0} />, container);

    flushSync(() => {
      root.render(<App value={1} />);
    });
    await flush();

    expect(events).toEqual(["0:true", "1:false"]);
  });

  test("runs tasks queued from event handlers after the next commit", async () => {
    let taskHtml: string | undefined;
    const container = document.createElement("div");
    const App = setup((handle) => {
      return () => (
        <button
          onClick={() => {
            handle.queueTask(() => {
              taskHtml = container.innerHTML;
            });
            void handle.update();
          }}
        >
          click
        </button>
      );
    });
    render(<App />, container);

    click(container, "button");
    await flush();

    expect(taskHtml).toBe("<button>click</button>");
  });

  test("flushes remaining tasks with an aborted signal on unmount", async () => {
    let taskSignal: AbortSignal | undefined;
    let queue: (() => void) | undefined;
    const App = setup((handle) => {
      queue = () => {
        handle.queueTask((signal) => {
          taskSignal = signal;
        });
      };
      return () => <p>bye</p>;
    });
    const container = document.createElement("div");
    const root = render(<App />, container);

    queue?.();
    root.unmount();
    await flush();

    expect(taskSignal?.aborted).toBe(true);
  });
});
