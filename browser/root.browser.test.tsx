/** @jsxImportSource hono-handle */
import type { Component, Handle } from "hono-handle";
import { describe, expect, test } from "vitest";
import { createRoot, render, unmount } from "hono-handle";

const flush = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe("root helpers", () => {
  test("render() reuses the same root and preserves setup state", async () => {
    let setups = 0;
    const App: Component<{ label: string }> = (handle: Handle<{ label: string }>) => {
      setups++;
      return () => <button>{handle.props.label}</button>;
    };
    const container = document.createElement("div");

    const first = render(<App label="first" />, container);
    const second = render(<App label="second" />, container);
    await flush();

    expect(second).toBe(first);
    expect(container.innerHTML).toBe("<button>second</button>");
    expect(setups).toBe(1);
  });

  test("createRoot() can unmount the tree", async () => {
    const App: Component = () => {
      return () => <p>mounted</p>;
    };
    const container = document.createElement("div");
    const root = createRoot(container);

    root.render(<App />);
    expect(container.innerHTML).toBe("<p>mounted</p>");

    root.unmount();
    await flush();
    expect(container.innerHTML).toBe("");
  });

  test("unmount() removes a tree rendered with render()", async () => {
    let setups = 0;
    const App: Component = () => {
      setups++;
      return () => <p>mounted</p>;
    };
    const container = document.createElement("div");

    render(<App />, container);
    unmount(container);
    await flush();
    expect(container.innerHTML).toBe("");

    render(<App />, container);
    await flush();
    expect(container.innerHTML).toBe("<p>mounted</p>");
    expect(setups).toBe(2);
  });
});
