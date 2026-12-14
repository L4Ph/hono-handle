/** @jsxImportSource hono/jsx */
import { describe, expect, test } from "vite-plus/test";
import { createHandleContext, setup } from "../src/index.ts";
import { renderToReadableStream, renderToString } from "../src/server.ts";

describe("server rendering", () => {
  test("runs setup and render once per rendered instance", () => {
    const App = setup(() => {
      const value = 42;
      return () => <p>{value}</p>;
    });

    expect(renderToString(<App />)).toBe("<p>42</p>");
  });

  test("throws when update() is called during setup", () => {
    const App = setup((handle) => {
      void handle.update();
      return () => <p>never</p>;
    });

    expect(() => renderToString(<App />)).toThrow(/server rendering/);
  });

  test("throws when update() is called during render", () => {
    const App = setup((handle) => {
      return () => {
        void handle.update();
        return <p>never</p>;
      };
    });

    expect(() => renderToString(<App />)).toThrow(/server rendering/);
  });

  test("does not run queued tasks", () => {
    let ran = false;
    const App = setup((handle) => {
      handle.queueTask(() => {
        ran = true;
      });
      return () => <p>ok</p>;
    });

    expect(renderToString(<App />)).toBe("<p>ok</p>");
    expect(ran).toBe(false);
  });

  test("provides handle.context to descendants", () => {
    const Theme = createHandleContext("light", "Theme");
    const Label = setup((handle) => {
      return () => <span>{handle.context.get(Theme)}</span>;
    });
    const Provider = setup((handle) => {
      handle.context.set(Theme, "dark");
      return () => <Label />;
    });

    expect(renderToString(<Provider />)).toBe("<span>dark</span>");
    expect(renderToString(<Label />)).toBe("<span>light</span>");
  });

  test("renders to a readable stream", async () => {
    const App = setup(() => {
      return () => <p>streamed</p>;
    });

    const stream = await renderToReadableStream(<App />);
    expect(await new Response(stream).text()).toBe("<p>streamed</p>");
  });
});
