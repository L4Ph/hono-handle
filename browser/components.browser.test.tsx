/** @jsxImportSource hono-handle */
import { describe, expect, test, vi } from "vitest";
import { render } from "hono-handle";
import type { Handle, Component } from "hono-handle";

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

describe("components", () => {
  test("runs setup once and updates on handle.update()", async () => {
    const setupFn = vi.fn((handle: Handle<{ step: number }>) => {
      let count = 0;
      return () => (
        <button
          onClick={() => {
            count += handle.props.step;
            handle.update();
          }}
        >
          {count}
        </button>
      );
    });
    const Counter: Component<{ step: number }> = setupFn;
    const container = document.createElement("div");
    const root = render(<Counter step={1} />, container);

    expect(container.innerHTML).toBe("<button>0</button>");
    expect(setupFn).toHaveBeenCalledTimes(1);

    click(container, "button");
    await flush();
    expect(container.innerHTML).toBe("<button>1</button>");
    expect(setupFn).toHaveBeenCalledTimes(1);

    root.render(<Counter step={10} />);
    await flush();
    click(container, "button");
    await flush();
    expect(container.innerHTML).toBe("<button>11</button>");
    expect(setupFn).toHaveBeenCalledTimes(1);
  });

  test("keeps handle.props identity stable while updating its values", async () => {
    let seen: { value: number } | undefined;
    const App: Component<{ value: number }> = (handle: Handle<{ value: number }>) => {
      seen = handle.props;
      return () => <span>{handle.props.value}</span>;
    };
    const container = document.createElement("div");
    const root = render(<App value={1} />, container);
    const first = seen;

    root.render(<App value={2} />);
    await flush();

    expect(seen).toBe(first);
    expect(seen?.value).toBe(2);
    expect(container.innerHTML).toBe("<span>2</span>");
  });

  test("update() resolves after commit and aborts its signal on the next render", async () => {
    const signals: AbortSignal[] = [];
    const App: Component = (handle: Handle<{}>) => {
      return () => (
        <button
          onClick={() => {
            void handle.update().then((signal) => signals.push(signal));
          }}
        >
          0
        </button>
      );
    };
    const container = document.createElement("div");
    render(<App />, container);

    click(container, "button");
    await flush();
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);

    click(container, "button");
    await flush();
    expect(signals).toHaveLength(2);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
  });

  test("update() during setup warns and resolves after the initial commit", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let update: Promise<AbortSignal> | undefined;
    const App: Component = (handle: Handle<{}>) => {
      update = handle.update();
      return () => <p>ok</p>;
    };
    const container = document.createElement("div");
    render(<App />, container);

    const signal = await update;
    expect(signal?.aborted).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Ignored handle.update()"));
    warn.mockRestore();
  });

  test("batches multiple update() calls in the same task", async () => {
    let renders = 0;
    let update: (() => void) | undefined;
    const App: Component = (handle: Handle<{}>) => {
      update = () => {
        handle.update();
        handle.update();
        handle.update();
      };
      return () => {
        renders++;
        return <p>{renders}</p>;
      };
    };
    const container = document.createElement("div");
    render(<App />, container);

    expect(renders).toBe(1);
    update?.();
    await flush();
    expect(renders).toBe(2);
  });

  test("exposes a stable id across renders", async () => {
    const ids: string[] = [];
    const App: Component = (handle: Handle<{}>) => {
      return () => {
        ids.push(handle.id);
        return <label for={handle.id}>{handle.id}</label>;
      };
    };
    const container = document.createElement("div");
    const root = render(<App />, container);
    root.render(<App />);
    await flush();

    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
    expect(container.querySelector("label")?.htmlFor).toBe(ids[0]);
  });

  test("update() during render throws", () => {
    const App: Component = (handle: Handle<{}>) => {
      return () => {
        handle.update();
        return <p>never</p>;
      };
    };
    const container = document.createElement("div");

    expect(() => render(<App />, container)).toThrow(/rendering/);
  });

  test("aborts handle.signal and update() after unmount", async () => {
    let signal: AbortSignal | undefined;
    let update: (() => Promise<AbortSignal>) | undefined;
    const App: Component = (handle: Handle<{}>) => {
      signal = handle.signal;
      update = () => handle.update();
      return () => <p>bye</p>;
    };
    const container = document.createElement("div");
    const root = render(<App />, container);

    expect(signal?.aborted).toBe(false);
    root.unmount();
    await flush();

    expect(signal?.aborted).toBe(true);
    const after = await update?.();
    expect(after?.aborted).toBe(true);
  });
});
