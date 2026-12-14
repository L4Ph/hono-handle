/** @jsxImportSource hono-handle */
import { afterEach, describe, expect, test, vi } from "vitest";
import { createRoot, render, unmount } from "hono-handle";
import type { Component, Handle, Root } from "hono-handle";
import type { Child } from "hono/jsx";

const flush = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};

const roots: Root[] = [];
const containers: HTMLElement[] = [];

const makeContainer = (): HTMLElement => {
  const container = document.createElement("div");
  document.body.append(container);
  containers.push(container);
  return container;
};

const trackRoot = (root: Root): Root => {
  roots.push(root);
  return root;
};

afterEach(() => {
  for (const root of roots.splice(0)) {
    root.unmount();
  }
  for (const container of containers.splice(0)) {
    container.remove();
  }
});

describe("client edge cases", () => {
  test("createRoot returns a Root, warns on options, and clears the container", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const container = makeContainer();
    container.innerHTML = "<p>old</p>";

    const root = trackRoot(createRoot(container, { foo: 1 } as never));
    expect(typeof root.render).toBe("function");
    expect(typeof root.unmount).toBe("function");
    expect(warn).toHaveBeenCalled();

    root.render(<p>one</p>);
    expect(container.textContent).toBe("one");
    root.render(<p>two</p>);
    expect(container.textContent).toBe("two");
    root.unmount();
    expect(container.textContent).toBe("");

    warn.mockRestore();
  });

  test("render() returns a Root and reuses component instances", async () => {
    let setups = 0;
    const App: Component<{ value: string }> = (handle: Handle<{ value: string }>) => {
      setups++;
      return () => <p>{handle.props.value}</p>;
    };
    const container = makeContainer();
    const root = trackRoot(render(<App value="one" />, container));
    await flush();
    expect(container.textContent).toBe("one");

    root.render(<App value="two" />);
    await flush();
    expect(container.textContent).toBe("two");
    expect(setups).toBe(1);
  });

  test("propagates setup and render errors", () => {
    const container = makeContainer();
    const SetupError: Component = () => {
      throw new Error("setup boom");
    };
    expect(() => render(<SetupError />, container)).toThrow("setup boom");
    expect(container.textContent).toBe("");

    const RenderError: Component = () => {
      return () => {
        throw new Error("render boom");
      };
    };
    expect(() => render(<RenderError />, container)).toThrow("render boom");

    const NotARender: Component = (() => <p>no</p>) as unknown as Component;
    expect(() => render(<NotARender />, container)).toThrow(
      /NotARender must return a render function/,
    );
  });

  test("update() during render throws with the component name", () => {
    function Named(handle: Handle) {
      return () => {
        handle.update();
        return <p>never</p>;
      };
    }
    const App: Component = Named;
    const container = makeContainer();
    expect(() => render(<App />, container)).toThrow(/Named.*rendering/);
  });

  test("update() during setup warns and resolves after the initial commit", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let pending: Promise<AbortSignal> | undefined;
    const App: Component = (handle: Handle<{}>) => {
      pending = handle.update();
      return () => <p>ok</p>;
    };
    const container = makeContainer();
    render(<App />, container);

    const signal = await pending!;
    expect(signal.aborted).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Ignored handle.update()"));
    warn.mockRestore();
  });

  test("switching to innerHTML unmounts children and aborts their signal", async () => {
    let childSignal: AbortSignal | undefined;
    const Child: Component = (handle: Handle<{}>) => {
      childSignal = handle.signal;
      return () => <span>child</span>;
    };
    const container = makeContainer();
    const root = trackRoot(
      render(
        <div>
          <Child />
        </div>,
        container,
      ),
    );
    await flush();
    expect(childSignal?.aborted).toBe(false);

    root.render(<div innerHTML="<b>x</b>" />);
    await flush();
    expect(childSignal?.aborted).toBe(true);
    expect(container.innerHTML).toBe("<div><b>x</b></div>");
  });

  test("keyed insertions and removals preserve state by key", async () => {
    const Item: Component<{ id: string }> = (handle: Handle<{ id: string }>) => {
      let count = 0;
      return () => (
        <button
          onClick={() => {
            count++;
            handle.update();
          }}
        >
          {handle.props.id}:{count}
        </button>
      );
    };
    let order = ["a", "b"];
    let setOrder: ((ids: string[]) => void) | undefined;
    const List: Component = (handle: Handle<{}>) => {
      setOrder = (ids) => {
        order = ids;
        handle.update();
      };
      return () => (
        <div>
          {order.map((id) => (
            <Item key={id} id={id} />
          ))}
        </div>
      );
    };
    const container = makeContainer();
    trackRoot(render(<List />, container));

    const buttons = () => [...container.querySelectorAll("button")].map((node) => node.textContent);
    (container.querySelector("button") as HTMLButtonElement).click();
    await flush();
    expect(buttons()).toEqual(["a:1", "b:0"]);

    setOrder?.(["a", "b", "c"]);
    await flush();
    expect(buttons()).toEqual(["a:1", "b:0", "c:0"]);

    setOrder?.(["b"]);
    await flush();
    expect(buttons()).toEqual(["b:0"]);

    setOrder?.(["c", "a", "b"]);
    await flush();
    expect(buttons()).toEqual(["c:0", "a:0", "b:0"]);
  });

  test("context pops after a provider and a sibling sees no value", () => {
    const Theme: Component<{ children?: Child }, string> = (handle) => {
      return () => {
        handle.context.set("dark");
        return handle.props.children;
      };
    };
    const Label: Component = (handle) => {
      return () => <span>{handle.context.get(Theme) ?? "light"}</span>;
    };
    const container = makeContainer();
    trackRoot(
      render(
        <div>
          <Theme>
            <Label />
          </Theme>
          <Label />
        </div>,
        container,
      ),
    );
    expect(container.textContent).toBe("darklight");
  });

  test("removes attributes, listeners, and values that disappear", async () => {
    const calls: string[] = [];
    const App: Component<{ removed: boolean }> = (handle: Handle<{ removed: boolean }>) => {
      return () =>
        handle.props.removed ? (
          <input />
        ) : (
          <input
            class="field"
            style={{ color: "red" }}
            value="x"
            disabled
            onInput={() => calls.push("input")}
          />
        );
    };
    const container = makeContainer();
    const root = trackRoot(render(<App removed={false} />, container));
    await flush();
    const input = container.querySelector("input") as HTMLInputElement;
    expect(input.className).toBe("field");
    expect(input.style.color).toBe("red");
    expect(input.value).toBe("x");
    expect(input.disabled).toBe(true);

    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(calls).toEqual(["input"]);

    root.render(<App removed={true} />);
    await flush();
    expect(input.className).toBe("");
    expect(input.getAttribute("style")).toBe(null);
    expect(input.value).toBe("");
    expect(input.disabled).toBe(false);

    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(calls).toEqual(["input"]);
  });

  test("unmount() removes a cached render root", async () => {
    const App: Component = () => {
      return () => <p>cached</p>;
    };
    const container = makeContainer();
    render(<App />, container);
    await flush();
    expect(container.textContent).toBe("cached");
    unmount(container);
    await flush();
    expect(container.textContent).toBe("");
  });
});
