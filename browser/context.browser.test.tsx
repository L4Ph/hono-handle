/** @jsxImportSource hono-handle */
import type { Component } from "hono-handle";
import { render } from "hono-handle";
import type { Child } from "hono/jsx";
import { describe, expect, test } from "vitest";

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
  test("returns undefined when no provider exists", () => {
    const Theme: Component<{ value: string; children?: Child }, string> = () => () => null;
    const Label: Component = (handle) => {
      return () => <span>{handle.context.get(Theme) ?? "none"}</span>;
    };
    const container = document.createElement("div");

    render(<Label />, container);
    expect(container.innerHTML).toBe("<span>none</span>");
  });

  test("provides a value to descendants and updates it", async () => {
    const Theme: Component<{ value: string; children?: Child }, string> = (handle) => {
      return () => {
        handle.context.set(handle.props.value);
        return handle.props.children;
      };
    };
    const Label: Component = (handle) => {
      return () => <span>{handle.context.get(Theme)}</span>;
    };
    const container = document.createElement("div");
    const root = render(
      <Theme value="dark">
        <Label />
      </Theme>,
      container,
    );

    expect(container.innerHTML).toBe("<span>dark</span>");

    root.render(
      <Theme value="light">
        <Label />
      </Theme>,
    );
    await flush();
    expect(container.innerHTML).toBe("<span>light</span>");
  });

  test("uses the nearest provider", () => {
    const Theme: Component<{ value: string; children?: Child }, string> = (handle) => {
      return () => {
        handle.context.set(handle.props.value);
        return handle.props.children;
      };
    };
    const Label: Component = (handle) => {
      return () => <span>{handle.context.get(Theme)}</span>;
    };
    const container = document.createElement("div");

    render(
      <Theme value="outer">
        <Theme value="inner">
          <Label />
        </Theme>
      </Theme>,
      container,
    );
    expect(container.innerHTML).toBe("<span>inner</span>");
  });

  test("does not remount children when context changes", async () => {
    const Theme: Component<{ value: string; children?: Child }, string> = (handle) => {
      return () => {
        handle.context.set(handle.props.value);
        return handle.props.children;
      };
    };
    const ChildCounter: Component = (handle) => {
      let count = 0;
      return () => (
        <button
          onClick={() => {
            count++;
            handle.update();
          }}
        >
          {count}
        </button>
      );
    };
    const container = document.createElement("div");
    const root = render(
      <Theme value="dark">
        <ChildCounter />
      </Theme>,
      container,
    );

    click(container, "button");
    await flush();
    expect(container.textContent).toBe("1");

    root.render(
      <Theme value="light">
        <ChildCounter />
      </Theme>,
    );
    await flush();
    expect(container.textContent).toBe("1");
  });

  test("keeps the last rendered value available to event handlers", async () => {
    const Theme: Component<{ children?: Child }, string> = (handle) => {
      let next = "dark";
      const refresh = () => handle.update();
      return () => {
        handle.context.set(next);
        return (
          <button
            onClick={() => {
              next = "clicked";
              handle.context.set(next);
            }}
          >
            <Label />
            <i style={{ display: "none" }} onClick={refresh} />
          </button>
        );
      };
    };
    let read: (() => string | undefined) | undefined;
    const Label: Component = (handle) => {
      read = () => handle.context.get(Theme);
      return () => <span>{handle.context.get(Theme)}</span>;
    };
    const container = document.createElement("div");
    render(
      <Theme>
        <Label />
      </Theme>,
      container,
    );

    expect(read?.()).toBe("dark");

    click(container, "button");
    await flush();
    expect(container.textContent).toBe("dark");
    expect(read?.()).toBe("dark");

    click(container, "i");
    await flush();
    expect(container.textContent).toBe("clicked");
    expect(read?.()).toBe("clicked");
  });
});
