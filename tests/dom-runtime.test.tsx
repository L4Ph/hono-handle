/** @jsxImportSource hono/jsx/dom */
import { describe, expect, test } from "vite-plus/test";
import { createHandleContext, render, setup } from "../src/index.ts";

const flush = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe("hono/jsx/dom runtime", () => {
  test("works with the DOM JSX runtime", async () => {
    const Theme = createHandleContext("light", "Theme");
    const Label = setup((handle) => {
      return () => <span>{handle.context.get(Theme)}</span>;
    });
    const App = setup((handle) => {
      let count = 0;
      handle.context.set(Theme, "dark");
      return () => (
        <button
          onClick={() => {
            count++;
            void handle.update();
          }}
        >
          {count}
          <Label />
        </button>
      );
    });
    const container = document.createElement("div");
    render(<App />, container);

    expect(container.innerHTML).toBe("<button>0<span>dark</span></button>");

    container.querySelector("button")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await flush();

    expect(container.innerHTML).toBe("<button>1<span>dark</span></button>");
  });
});
