/** @jsxImportSource hono/jsx */
import { describe, expect, test } from "vite-plus/test";
import { createRoot, render, setup, unmount } from "../src/index.ts";

const flush = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe("root helpers", () => {
  test("render() reuses the same root and preserves setup state", async () => {
    let setups = 0;
    const App = setup<{ label: string }>((handle) => {
      setups++;
      return () => <button>{handle.props.label}</button>;
    });
    const container = document.createElement("div");

    const first = render(<App label="first" />, container);
    const second = render(<App label="second" />, container);
    await flush();

    expect(second).toBe(first);
    expect(container.innerHTML).toBe("<button>second</button>");
    expect(setups).toBe(1);
  });

  test("createRoot() can unmount the tree", async () => {
    const App = setup(() => {
      return () => <p>mounted</p>;
    });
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
    const App = setup(() => {
      setups++;
      return () => <p>mounted</p>;
    });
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
