/** @jsxImportSource hono-handle */
import { describe, expect, test } from "vitest";
import { render, unmount } from "hono-handle";
import type { Component } from "hono-handle";
import type { Child } from "hono/jsx";
import { renderToStream, renderToString } from "hono-handle/server";

const flush = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};

const makeContainer = (): HTMLElement => {
  const container = document.createElement("div");
  document.body.append(container);
  return container;
};

describe("server rendering and hydration", () => {
  test("renders setup components to HTML and hydrates without recreating nodes", async () => {
    const App: Component = (handle) => {
      let count = 0;
      return () => (
        <div id="app">
          <button
            onClick={() => {
              count++;
              handle.update();
            }}
          >
            {count}
          </button>
          {null}
          <>
            <span>fragment</span>
          </>
        </div>
      );
    };

    const html = await renderToString(<App />);
    expect(html).toContain('<div id="app">');
    expect(html).toContain("<button>0</button>");
    expect(html).toContain("<!--$-->");
    expect(html).toContain("<!--[-->");

    const container = makeContainer();
    container.innerHTML = html;
    const button = container.querySelector("button") as HTMLButtonElement;
    const root = render(<App />, container);

    expect(container.querySelector("button")).toBe(button);
    expect(container.textContent).toBe("0fragment");

    button.click();
    await flush();
    expect(container.textContent).toBe("1fragment");
    root.unmount();
    container.remove();
  });

  test("hydrates context and cleans up components", async () => {
    const Theme: Component<{ value: string; children?: Child }, string> = (handle) => {
      return () => {
        handle.context.set(handle.props.value);
        return handle.props.children;
      };
    };
    let cleaned = 0;
    const Label: Component = (handle) => {
      handle.signal.addEventListener("abort", () => {
        cleaned++;
      });
      return () => <span>{handle.context.get(Theme)}</span>;
    };
    const App: Component = () => () => (
      <Theme value="dark">
        <Label />
      </Theme>
    );

    const html = await renderToString(<App />);
    expect(html).toBe("<span>dark</span>");

    const container = makeContainer();
    container.innerHTML = html;
    const root = render(<App />, container);
    expect(container.innerHTML).toBe("<span>dark</span>");
    root.unmount();
    expect(cleaned).toBe(1);
    container.remove();
  });

  test("hydrates nested text, elements, and updates", async () => {
    const App: Component<{ label: string }> = (handle) => {
      return () => <p title={handle.props.label}>{handle.props.label}</p>;
    };
    const container = makeContainer();
    container.innerHTML = await renderToString(<App label="one" />);
    const root = render(<App label="one" />, container);
    expect(container.innerHTML).toBe('<p title="one">one</p>');

    root.render(<App label="two" />);
    await flush();
    expect(container.innerHTML).toBe('<p title="two">two</p>');
    unmount(container);
    expect(container.innerHTML).toBe("");
    container.remove();
  });

  test("renders to a readable stream", async () => {
    const App: Component = () => () => <p>streamed</p>;
    const stream = renderToStream(<App />);
    const html = await new Response(stream).text();
    expect(html).toBe("<p>streamed</p>");
  });
});
