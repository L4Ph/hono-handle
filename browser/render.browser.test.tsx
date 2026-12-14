/** @jsxImportSource hono-handle */
import type { Component, Handle } from "hono-handle";
import { describe, expect, test } from "vitest";
import { render, unmount } from "hono-handle";

const flush = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe("DOM rendering", () => {
  test("renders attributes, styles, values, and event handlers", async () => {
    let submitted = "";
    const App: Component = (handle: Handle<{}>) => {
      let value = "ramen";
      return () => (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submitted = value;
            handle.update();
          }}
        >
          <label htmlFor="q">Query</label>
          <input
            id="q"
            className="field"
            value={value}
            onInput={(event) => {
              value = (event.target as HTMLInputElement).value;
            }}
          />
          <button type="submit" disabled={false} style={{ color: "red" }}>
            Search
          </button>
          <span data-test="result">{submitted || "none"}</span>
        </form>
      );
    };
    const container = document.createElement("div");
    render(<App />, container);

    const input = container.querySelector("input") as HTMLInputElement;
    expect(input.value).toBe("ramen");
    expect(input.className).toBe("field");
    expect(container.querySelector("label")?.htmlFor).toBe("q");
    expect(container.querySelector("button")?.getAttribute("style")).toContain("color:red");

    input.value = "tonkotsu";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    container
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flush();

    expect(container.querySelector('[data-test="result"]')?.textContent).toBe("tonkotsu");
  });

  test("keeps keyed component state when children reorder", async () => {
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
    let order = ["a", "b", "c"];
    let reorder: (() => void) | undefined;
    const List: Component = (handle: Handle<{}>) => {
      reorder = () => {
        order = ["c", "a", "b"];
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
    const container = document.createElement("div");
    render(<List />, container);

    const buttons = () => [...container.querySelectorAll("button")].map((node) => node.textContent);
    (container.querySelector("button") as HTMLButtonElement).dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    await flush();
    expect(buttons()).toEqual(["a:1", "b:0", "c:0"]);

    reorder?.();
    await flush();
    expect(buttons()).toEqual(["c:0", "a:1", "b:0"]);
  });

  test("handles conditional children and arrays", async () => {
    const App: Component<{ show: boolean }> = (handle: Handle<{ show: boolean }>) => {
      return () => (
        <div>
          {handle.props.show ? <span>shown</span> : null}
          {[<b key="one">one</b>, <b key="two">two</b>]}
        </div>
      );
    };
    const container = document.createElement("div");
    const root = render(<App show={false} />, container);

    expect(container.querySelector("span")).toBeNull();
    expect(container.querySelectorAll("b")).toHaveLength(2);
    expect(container.textContent).toBe("onetwo");

    root.render(<App show={true} />);
    await flush();
    expect(container.querySelector("span")?.textContent).toBe("shown");
    expect(container.textContent).toBe("shownonetwo");
  });

  test("clears the container on the first render", () => {
    const container = document.createElement("div");
    container.innerHTML = "<p>old</p>";
    render(<p>new</p>, container);
    expect(container.textContent).toBe("new");
  });

  test("calls refs on mount and clears them on unmount", () => {
    let refEl: HTMLInputElement | null = null;
    const container = document.createElement("div");
    render(
      <input
        ref={(el: Element | null) => {
          refEl = el as HTMLInputElement | null;
        }}
      />,
      container,
    );
    expect(refEl).toBe(container.querySelector("input"));

    unmount(container);
    expect(refEl).toBeNull();
  });
});
