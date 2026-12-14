/** @jsxImportSource hono/jsx */
import { describe, expect, test } from "vite-plus/test";
import { createHandleContext, render, setup } from "../src/index.ts";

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

describe("handle.context", () => {
  test("returns the default value when no provider exists", () => {
    const Theme = createHandleContext("light", "Theme");
    const Label = setup((handle) => {
      return () => <span>{handle.context.get(Theme)}</span>;
    });
    const container = document.createElement("div");

    render(<Label />, container);
    expect(container.innerHTML).toBe("<span>light</span>");
  });

  test("provides a value to descendants and updates it", async () => {
    const Theme = createHandleContext("light", "Theme");
    const Label = setup((handle) => {
      return () => <span>{handle.context.get(Theme)}</span>;
    });
    const Provider = setup<{ value: string }>((handle) => {
      return () => {
        handle.context.set(Theme, handle.props.value);
        return <Label />;
      };
    });
    const container = document.createElement("div");
    const root = render(<Provider value="dark" />, container);

    expect(container.innerHTML).toBe("<span>dark</span>");

    root.render(<Provider value="light" />);
    await flush();
    expect(container.innerHTML).toBe("<span>light</span>");
  });

  test("uses the nearest provider", () => {
    const Theme = createHandleContext("light", "Theme");
    const Label = setup((handle) => {
      return () => <span>{handle.context.get(Theme)}</span>;
    });
    const Inner = setup((handle) => {
      return () => {
        handle.context.set(Theme, "inner");
        return <Label />;
      };
    });
    const Outer = setup((handle) => {
      return () => {
        handle.context.set(Theme, "outer");
        return <Inner />;
      };
    });
    const container = document.createElement("div");

    render(<Outer />, container);
    expect(container.innerHTML).toBe("<span>inner</span>");
  });

  test("does not remount children when context is added later", async () => {
    const Theme = createHandleContext("light", "Theme");
    const Child = setup((handle) => {
      let count = 0;
      return () => (
        <button
          onClick={() => {
            count++;
            void handle.update();
          }}
        >
          {count}
        </button>
      );
    });
    let provide: (() => void) | undefined;
    const Provider = setup((handle) => {
      provide = () => {
        handle.context.set(Theme, "dark");
        void handle.update();
      };
      return () => <Child />;
    });
    const container = document.createElement("div");
    render(<Provider />, container);

    click(container, "button");
    await flush();
    expect(container.textContent).toBe("1");

    provide?.();
    await flush();
    expect(container.textContent).toBe("1");
  });

  test("keeps the last rendered value available to event handlers", async () => {
    const Theme = createHandleContext("light", "Theme");
    let read: (() => string) | undefined;
    const Label = setup((handle) => {
      read = () => handle.context.get(Theme);
      return () => <span>{handle.context.get(Theme)}</span>;
    });
    let refresh: (() => void) | undefined;
    const Provider = setup<{ value: string }>((handle) => {
      handle.context.set(Theme, handle.props.value);
      refresh = () => {
        void handle.update();
      };
      return () => (
        <button
          onClick={() => {
            handle.context.set(Theme, "clicked");
          }}
        >
          <Label />
        </button>
      );
    });
    const container = document.createElement("div");
    render(<Provider value="dark" />, container);

    expect(read?.()).toBe("dark");

    // Changing the value without update() does not re-render descendants.
    click(container, "button");
    await flush();
    expect(container.textContent).toBe("dark");
    expect(read?.()).toBe("dark");

    // The next render makes the new value visible.
    refresh?.();
    await flush();
    expect(container.textContent).toBe("clicked");
    expect(read?.()).toBe("clicked");
  });
});
