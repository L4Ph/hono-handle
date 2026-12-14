import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import { raw } from "hono/html";
import { jsx } from "hono/jsx/jsx-runtime";
import { createHandleContext, createRoot, render, setup, unmount } from "../src/index.js";
import { renderToReadableStream, renderToString } from "../src/server.js";
import { SETUP_COMPONENT } from "../src/setup.js";
import type { Handle } from "../src/index.js";

const flush = async (turns = 4): Promise<void> => {
  for (let i = 0; i < turns; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

type Observer = (checkpoint: string, value: unknown) => void;

const guardDriver = async (observe: Observer, run: () => Promise<void>): Promise<void> => {
  try {
    await run();
    observe("crash", undefined);
  } catch (error) {
    observe("crash", String(error));
  }
};

type UpdateAction =
  | { kind: "add"; amount: number }
  | { kind: "setStep"; step: number }
  | { kind: "batch"; amounts: number[] }
  | { kind: "unmount" };

type UpdateHistory = {
  name: string;
  step: number;
  actions: UpdateAction[];
};

const updateHistories: UpdateHistory[] = [
  { name: "initial only", step: 1, actions: [] },
  { name: "one update", step: 1, actions: [{ kind: "add", amount: 1 }] },
  {
    name: "prop change then update",
    step: 1,
    actions: [
      { kind: "setStep", step: 3 },
      { kind: "add", amount: 2 },
    ],
  },
  {
    name: "batched updates",
    step: 1,
    actions: [{ kind: "batch", amounts: [1, 2, 3] }],
  },
  {
    name: "several rounds",
    step: 2,
    actions: [
      { kind: "add", amount: 1 },
      { kind: "setStep", step: 4 },
      { kind: "batch", amounts: [3, 1] },
      { kind: "add", amount: 2 },
    ],
  },
  {
    name: "update then unmount",
    step: 2,
    actions: [{ kind: "add", amount: 1 }, { kind: "unmount" }],
  },
  {
    name: "unmount without update",
    step: 5,
    actions: [{ kind: "unmount" }],
  },
];

type Snapshot = {
  text: string;
  setups: number;
  renders: number;
  signalAborted: boolean;
};

type ExpectedUpdate = {
  snapshots: Snapshot[];
  final: Snapshot;
  handleSignalAborted: boolean;
  metadata: {
    displayName: string;
    markerType: string;
    markerMatches: boolean;
  };
};

oracleProperty<UpdateHistory, ExpectedUpdate>({
  id: "handle-update",
  law: {
    statement:
      "For every sequence of state updates and prop changes, setup runs once, the rendered text is the model count, each update render sees the new props, batched updates produce one render, and unmount removes the tree and aborts the connected signal.",
    authority:
      "README: setup runs once, handle.update schedules a render, multiple calls in one task batch, handle.props is refreshed before render, and handle.signal aborts on removal.",
    limits:
      "This property covers one setup component, direct update calls, and synchronous DOM rendering. It does not cover context, queued tasks, keyed lists, SSR, or event-handler dispatch.",
  },
  histories: { enumerated: updateHistories },
  label: (history) => history.name,
  model: (history) => {
    let count = 0;
    let step = history.step;
    let renders = 1;
    let signalAborted = false;
    let hasSignal = false;
    const snapshots: Snapshot[] = [{ text: "0", setups: 1, renders, signalAborted }];

    for (const action of history.actions) {
      if (action.kind === "add") {
        count += action.amount * step;
        renders++;
        hasSignal = true;
        signalAborted = false;
        snapshots.push({
          text: String(count),
          setups: 1,
          renders,
          signalAborted,
        });
      } else if (action.kind === "setStep") {
        step = action.step;
        renders++;
        signalAborted = hasSignal;
        snapshots.push({
          text: String(count),
          setups: 1,
          renders,
          signalAborted,
        });
      } else if (action.kind === "batch") {
        count += action.amounts.reduce((total, amount) => total + amount, 0) * step;
        renders++;
        hasSignal = true;
        signalAborted = false;
        snapshots.push({
          text: String(count),
          setups: 1,
          renders,
          signalAborted,
        });
      } else {
        // Unmount removes the rendered tree. The last update signal is
        // aborted by removal, and so is the connected signal.
        signalAborted = hasSignal;
        snapshots.push({
          text: "",
          setups: 1,
          renders,
          signalAborted,
        });
      }
    }

    return {
      snapshots,
      final: snapshots.at(-1) as Snapshot,
      handleSignalAborted: history.actions.some((action) => action.kind === "unmount"),
      metadata: {
        displayName: "NamedCounter",
        markerType: "symbol",
        markerMatches: true,
      },
    };
  },
  driver: (history, observe) =>
    guardDriver(observe, async () => {
      let setups = 0;
      let renders = 0;
      let count = 0;
      let handleRef: Handle<{ step: number }> | undefined;
      let add: ((amount: number) => Promise<AbortSignal>) | undefined;
      let lastSignal: AbortSignal | undefined;

      function NamedCounter(handle: Handle<{ step: number }>) {
        setups++;
        handleRef = handle;
        count = 0;
        add = (amount: number) => {
          count += amount * handle.props.step;
          const promise = handle.updateAsync();
          void promise.then((signal) => {
            lastSignal = signal;
          });
          return promise;
        };
        return () => {
          renders++;
          return jsx("p", { children: String(count) });
        };
      }

      const App = setup(NamedCounter);

      const container = document.createElement("div");
      const root = render(jsx(App, { step: history.step }), container);
      await flush();

      const snapshots: Snapshot[] = [];
      const snapshot = () => {
        snapshots.push({
          text: container.textContent ?? "",
          setups,
          renders,
          signalAborted: lastSignal?.aborted ?? false,
        });
      };
      snapshot();

      for (const action of history.actions) {
        if (action.kind === "add") {
          const signal = await add!(action.amount);
          lastSignal = signal;
          await flush();
          snapshot();
        } else if (action.kind === "setStep") {
          root.render(jsx(App, { step: action.step }));
          await flush();
          snapshot();
        } else if (action.kind === "batch") {
          const signals = await Promise.all(action.amounts.map((amount) => add!(amount)));
          lastSignal = signals.at(-1);
          await flush();
          snapshot();
        } else {
          root.unmount();
          await flush();
          snapshot();
        }
      }

      observe("snapshots", snapshots);
      observe("final", snapshots.at(-1));
      observe("handleSignalAborted", handleRef?.signal.aborted);
      observe("metadata", {
        displayName: App.displayName,
        markerType: typeof SETUP_COMPONENT,
        markerMatches:
          (App as unknown as Record<symbol, unknown>)[SETUP_COMPONENT] === NamedCounter,
      });
    }),
  check: (_history, observations, expected) => {
    const observation = (checkpoint: string) =>
      observations.find((item) => item.checkpoint === checkpoint)?.value;

    return (
      differs("crash", "handle-update", observation("crash"), undefined) ??
      differs("metadata", "handle-update", observation("metadata"), expected.metadata) ??
      differs("snapshots", "handle-update", observation("snapshots"), expected.snapshots) ??
      differs("final", "handle-update", observation("final"), expected.final) ??
      differs(
        "handleSignalAborted",
        "handle-update",
        observation("handleSignalAborted"),
        expected.handleSignalAborted,
      ) ??
      pass
    );
  },
  calibrations: [
    {
      name: "wrong final text",
      law: "handle-update",
      history: { enumerated: "several rounds" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "final"
            ? {
                ...observation,
                value: {
                  ...(observation.value as Snapshot),
                  text: "wrong",
                },
              }
            : observation,
        ),
    },
  ],
  owns: ["src/setup.ts", "src/dom.ts"],
});

type ContextHistory = {
  name: string;
  tree: "default" | "provider" | "nested" | "siblings";
  initial: string;
  next?: string;
  update: boolean;
};

const contextHistories: ContextHistory[] = [
  { name: "default", tree: "default", initial: "", update: false },
  { name: "provider value", tree: "provider", initial: "dark", update: false },
  {
    name: "set without update",
    tree: "provider",
    initial: "dark",
    next: "light",
    update: false,
  },
  {
    name: "set then update",
    tree: "provider",
    initial: "dark",
    next: "light",
    update: true,
  },
  {
    name: "empty string is not the default",
    tree: "provider",
    initial: "",
    next: "dark",
    update: true,
  },
  { name: "nearest provider", tree: "nested", initial: "", update: false },
  {
    name: "provider then sibling",
    tree: "siblings",
    initial: "dark",
    update: false,
  },
];

oracleProperty<ContextHistory, { snapshots: string[] }>({
  id: "handle-context",
  law: {
    statement:
      "For every handle-context tree, a consumer reads the nearest provider's value or the context default; setting a value does not re-render descendants by itself, and the next update makes the set value visible.",
    authority:
      "README: handle.context.set() does not schedule a render; call handle.update() when descendants should render with the new value; the nearest provider wins.",
    limits:
      "This property covers object-keyed contexts, one provider chain, and synchronous reads. It does not cover event-handler reads or async component boundaries.",
  },
  histories: { enumerated: contextHistories },
  label: (history) => history.name,
  model: (history) => {
    const base =
      history.tree === "default"
        ? "light"
        : history.tree === "nested"
          ? "inner"
          : history.tree === "siblings"
            ? "darklight"
            : history.initial;
    const snapshots = [base];
    if (history.next !== undefined) {
      snapshots.push(base);
      if (history.update) {
        snapshots.push(history.next);
      }
    }
    return { snapshots };
  },
  driver: (history, observe) =>
    guardDriver(observe, async () => {
      const Theme = createHandleContext("light", "Theme");
      const Label = setup((handle) => {
        return () => jsx("span", { children: handle.context.get(Theme) });
      });
      let setValue: ((value: string) => void) | undefined;
      let refresh: (() => void) | undefined;
      const Provider = setup<{ value: string }>((handle) => {
        handle.context.set(Theme, handle.props.value);
        setValue = (value) => handle.context.set(Theme, value);
        refresh = () => {
          handle.update();
        };
        return () => jsx(Label, {});
      });
      const Inner = setup((handle) => {
        handle.context.set(Theme, "inner");
        return () => jsx(Label, {});
      });
      const Outer = setup((handle) => {
        handle.context.set(Theme, "outer");
        return () => jsx(Inner, {});
      });

      const container = document.createElement("div");
      const tree =
        history.tree === "default"
          ? jsx(Label, {})
          : history.tree === "nested"
            ? jsx(Outer, {})
            : history.tree === "siblings"
              ? jsx("div", {
                  children: [jsx(Provider, { value: history.initial }), jsx(Label, {})],
                })
              : jsx(Provider, { value: history.initial });
      render(tree, container);
      await flush();

      const snapshots = [container.textContent ?? ""];
      if (history.next !== undefined) {
        setValue?.(history.next);
        await flush();
        snapshots.push(container.textContent ?? "");
        if (history.update) {
          refresh?.();
          await flush();
          snapshots.push(container.textContent ?? "");
        }
      }

      observe("snapshots", snapshots);
    }),
  check: (_history, observations, expected) => {
    const observation = (checkpoint: string) =>
      observations.find((item) => item.checkpoint === checkpoint)?.value;
    return (
      differs("crash", "handle-context", observation("crash"), undefined) ??
      differs("snapshots", "handle-context", observation("snapshots"), expected.snapshots) ??
      pass
    );
  },
  calibrations: [
    {
      name: "wrong context text",
      law: "handle-context",
      history: { enumerated: "set then update" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "snapshots"
            ? {
                ...observation,
                value: ["wrong"],
              }
            : observation,
        ),
    },
  ],
  owns: ["src/context.ts", "src/internal/context.ts", "src/dom.ts"],
});

type ContextKeyHistory = {
  name: string;
};

oracleProperty<ContextKeyHistory, Record<string, unknown>>({
  id: "handle-context-key",
  law: {
    statement:
      "For every createHandleContext() call, the context exposes its default value and debug name, its key is a symbol named by the debug name, and two calls create different keys.",
    authority:
      "README: createHandleContext(defaultValue, name?) creates a context key for handle.context.",
    limits:
      "This property covers the constructor's metadata. It does not cover provider lookup; handle-context owns that.",
  },
  histories: { enumerated: [{ name: "metadata" }] },
  label: (history) => history.name,
  model: () => ({
    defaultValue: "light",
    name: "Theme",
    keyType: "symbol",
    keyDescription: "Theme",
    distinct: true,
  }),
  driver: (_history, observe) =>
    guardDriver(observe, async () => {
      const first = createHandleContext("light", "Theme");
      const second = createHandleContext("light", "Theme");
      observe("result", {
        defaultValue: first.defaultValue,
        name: first.name,
        keyType: typeof first.key,
        keyDescription: typeof first.key === "symbol" ? first.key.description : undefined,
        distinct: first.key !== second.key,
      });
    }),
  check: (_history, observations, expected) => {
    const observation = (checkpoint: string) =>
      observations.find((item) => item.checkpoint === checkpoint)?.value;
    return (
      differs("crash", "handle-context-key", observation("crash"), undefined) ??
      differs("result", "handle-context-key", observation("result"), expected) ??
      pass
    );
  },
  calibrations: [
    {
      name: "wrong context name",
      law: "handle-context-key",
      history: { enumerated: "metadata" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "result"
            ? {
                ...observation,
                value: { ...(observation.value as object), name: "wrong" },
              }
            : observation,
        ),
    },
  ],
  owns: ["src/context.ts"],
});

type SsrCase = {
  name: string;
  kind:
    | "element"
    | "component"
    | "context"
    | "update"
    | "task"
    | "void"
    | "nested"
    | "attributes"
    | "boolean-attrs"
    | "innerHTML"
    | "raw"
    | "plain"
    | "array"
    | "escape"
    | "html-for"
    | "ignored-events"
    | "null"
    | "number"
    | "style-string"
    | "update-async"
    | "value-kinds"
    | "symbol"
    | "bigint"
    | "unknown-object"
    | "function-value"
    | "promise"
    | "unsupported-tag"
    | "attrs-null"
    | "attrs-true"
    | "style-empty"
    | "innerHTML-empty"
    | "context-sibling"
    | "setup-error"
    | "render-error"
    | "stream";
};

const ssrCases: SsrCase[] = [
  { name: "element attributes and escaping", kind: "element" },
  { name: "setup component", kind: "component" },
  { name: "context provider", kind: "context" },
  { name: "update throws", kind: "update" },
  { name: "task is a no-op", kind: "task" },
  { name: "void element", kind: "void" },
  { name: "nested elements", kind: "nested" },
  { name: "extra attributes", kind: "attributes" },
  { name: "boolean attributes", kind: "boolean-attrs" },
  { name: "innerHTML", kind: "innerHTML" },
  { name: "raw html", kind: "raw" },
  { name: "plain component", kind: "plain" },
  { name: "array children", kind: "array" },
  { name: "escaped text and attributes", kind: "escape" },
  { name: "htmlFor", kind: "html-for" },
  { name: "events are ignored", kind: "ignored-events" },
  { name: "null", kind: "null" },
  { name: "number value", kind: "number" },
  { name: "style string", kind: "style-string" },
  { name: "updateAsync throws", kind: "update-async" },
  { name: "value kinds", kind: "value-kinds" },
  { name: "symbol value", kind: "symbol" },
  { name: "bigint value", kind: "bigint" },
  { name: "unknown object value", kind: "unknown-object" },
  { name: "function value", kind: "function-value" },
  { name: "promise value", kind: "promise" },
  { name: "unsupported tag", kind: "unsupported-tag" },
  { name: "null boolean attributes", kind: "attrs-null" },
  { name: "true and zero attributes", kind: "attrs-true" },
  { name: "empty style", kind: "style-empty" },
  { name: "empty innerHTML", kind: "innerHTML-empty" },
  { name: "context sibling", kind: "context-sibling" },
  { name: "setup error", kind: "setup-error" },
  { name: "render error", kind: "render-error" },
  { name: "stream", kind: "stream" },
];

type SsrExpected = {
  html?: string;
  error?: string;
  errorContains?: string;
  errorContainsServer?: boolean;
  taskRan?: boolean;
};

oracleProperty<SsrCase, SsrExpected>({
  id: "handle-ssr",
  law: {
    statement:
      "For every deterministic tree, renderToString emits the expected HTML, escapes text and attribute values, keeps setup and render running once, throws on handle.update(), and does nothing for handle.queueTask().",
    authority:
      "README: the server entry runs setup and render, handle.update() throws, handle.queueTask() does nothing, and renderToString emits HTML.",
    limits:
      "This property covers a single synchronous render. It does not cover streaming chunk boundaries, async components, or hydration.",
  },
  histories: { enumerated: ssrCases },
  label: (history) => history.name,
  model: (history): SsrExpected => {
    switch (history.kind) {
      case "element":
        return {
          html: '<section id="x" class="box"><h1>Ramen</h1><p>&lt;hot&gt;</p></section>',
        };
      case "component":
        return { html: "<p>3</p>" };
      case "context":
        return { html: "<span>dark</span>" };
      case "update":
        return { errorContainsServer: true };
      case "task":
        return { html: "<p>task</p>", taskRan: false };
      case "void":
        return { html: '<input value="x" disabled="">' };
      case "nested":
        return { html: "<ul><li>a</li><li>b</li></ul>" };
      case "attributes":
        return {
          html: '<div style="color:red;font-size:12" tabindex="2" role="note" data-x="1" aria-label="a"></div>',
        };
      case "boolean-attrs":
        return { html: '<input checked="">' };
      case "innerHTML":
        return { html: "<div><b>x</b></div>" };
      case "raw":
        return { html: "<div><i>x</i></div>" };
      case "plain":
        return { html: "<p>plain</p>" };
      case "array":
        return { html: "<div><span>a</span><b>b</b></div>" };
      case "escape":
        return { html: '<div title="a&quot;b">&lt;x&gt;</div>' };
      case "html-for":
        return { html: '<label for="x">Name</label>' };
      case "ignored-events":
        return { html: "<button>x</button>" };
      case "null":
        return { html: "" };
      case "number":
        return { html: '<input value="2">' };
      case "style-string":
        return { html: '<div style="color:blue"></div>' };
      case "update-async":
        return { errorContainsServer: true };
      case "value-kinds":
        return { html: "<p>010</p>" };
      case "symbol":
        return { html: "<p>Symbol(ramen)</p>" };
      case "bigint":
        return { html: "<p>10</p>" };
      case "unknown-object":
        return { html: "<p>{&quot;a&quot;:1}</p>" };
      case "function-value":
        return { html: "<p>function ramen() {}</p>" };
      case "promise":
        return { errorContains: "async" };
      case "unsupported-tag":
        return { errorContains: "Unsupported JSX tag" };
      case "attrs-null":
        return {
          html: '<input hidden="" readonly="" multiple="" selected="" required="">',
        };
      case "attrs-true":
        return { html: '<div title="" data-x="0"></div>' };
      case "style-empty":
        return { html: "<div></div>" };
      case "innerHTML-empty":
        return { html: "<div></div>" };
      case "context-sibling":
        return { html: "<div><span>dark</span><span>light</span></div>" };
      case "setup-error":
        return { errorContains: "setup boom" };
      case "render-error":
        return { errorContains: "render boom" };
      case "stream":
        return { html: "<p>stream</p>" };
    }
  },
  driver: (history, observe) =>
    guardDriver(observe, async () => {
      if (history.kind === "update" || history.kind === "update-async") {
        const App = setup((handle) => {
          if (history.kind === "update-async") {
            void handle.updateAsync();
          } else {
            handle.update();
          }
          return () => jsx("p", { children: "never" });
        });
        try {
          renderToString(jsx(App, {}));
          observe("result", { errorContainsServer: false });
        } catch (error) {
          observe("result", {
            errorContainsServer: String(error).includes("server rendering"),
          });
        }
        return;
      }

      if (history.kind === "task") {
        let ran = false;
        const App = setup((handle) => {
          handle.queueTask(() => {
            ran = true;
          });
          return () => jsx("p", { children: "task" });
        });
        const html = renderToString(jsx(App, {}));
        observe("result", { html, taskRan: ran });
        return;
      }

      if (history.kind === "component") {
        const App = setup(() => {
          return () => jsx("p", { children: "3" });
        });
        observe("result", { html: renderToString(jsx(App, {})) });
        return;
      }

      if (history.kind === "context") {
        const Theme = createHandleContext("light", "Theme");
        const Label = setup((handle) => {
          return () => jsx("span", { children: handle.context.get(Theme) });
        });
        const Provider = setup((handle) => {
          handle.context.set(Theme, "dark");
          return () => jsx(Label, {});
        });
        observe("result", { html: renderToString(jsx(Provider, {})) });
        return;
      }

      if (history.kind === "value-kinds") {
        observe("result", {
          html: renderToString(
            jsx("p", {
              children: [null, undefined, true, false, 0, 10n] as never,
            }),
          ),
        });
        return;
      }

      if (history.kind === "symbol") {
        observe("result", {
          html: renderToString(jsx("p", { children: Symbol("ramen") as never })),
        });
        return;
      }

      if (history.kind === "bigint") {
        observe("result", {
          html: renderToString(jsx("p", { children: 10n as never })),
        });
        return;
      }

      if (history.kind === "unknown-object") {
        observe("result", {
          html: renderToString(jsx("p", { children: { a: 1 } as never })),
        });
        return;
      }

      if (history.kind === "function-value") {
        function ramen() {}
        observe("result", {
          html: renderToString(jsx("p", { children: ramen as never })),
        });
        return;
      }

      if (history.kind === "promise") {
        const App = setup(() => {
          return (() => Promise.resolve(jsx("p", { children: "x" }))) as never;
        });
        try {
          observe("result", { html: renderToString(jsx(App, {})) });
        } catch (error) {
          observe("result", { error: String(error) });
        }
        return;
      }

      if (history.kind === "unsupported-tag") {
        try {
          observe("result", {
            html: renderToString({ tag: Symbol("x"), props: {} } as never),
          });
        } catch (error) {
          observe("result", { error: String(error) });
        }
        return;
      }

      if (history.kind === "attrs-null") {
        observe("result", {
          html: renderToString(
            jsx("input", {
              title: null,
              hidden: true,
              readOnly: true,
              multiple: true,
              selected: true,
              required: true,
              "data-x": false,
            }),
          ),
        });
        return;
      }

      if (history.kind === "attrs-true") {
        observe("result", {
          html: renderToString(jsx("div", { title: true, "data-x": 0 })),
        });
        return;
      }

      if (history.kind === "style-empty") {
        observe("result", {
          html: renderToString(jsx("div", { style: "" })),
        });
        return;
      }

      if (history.kind === "innerHTML-empty") {
        observe("result", {
          html: renderToString(jsx("div", { innerHTML: "" })),
        });
        return;
      }

      if (history.kind === "context-sibling") {
        const Theme = createHandleContext("light", "Theme");
        const Label = setup((handle) => {
          return () => jsx("span", { children: handle.context.get(Theme) });
        });
        const Provider = setup((handle) => {
          handle.context.set(Theme, "dark");
          return () => jsx(Label, {});
        });
        observe("result", {
          html: renderToString(
            jsx("div", {
              children: [jsx(Provider, {}), jsx(Label, {})],
            }),
          ),
        });
        return;
      }

      if (history.kind === "setup-error") {
        const Bad = setup(() => {
          throw new Error("setup boom");
        });
        try {
          observe("result", { html: renderToString(jsx(Bad, {})) });
        } catch (error) {
          observe("result", { error: String(error) });
        }
        return;
      }

      if (history.kind === "render-error") {
        const Bad = setup(() => {
          return () => {
            throw new Error("render boom");
          };
        });
        try {
          observe("result", { html: renderToString(jsx(Bad, {})) });
        } catch (error) {
          observe("result", { error: String(error) });
        }
        return;
      }

      if (history.kind === "stream") {
        const stream = await renderToReadableStream(jsx("p", { children: "stream" }));
        observe("result", { html: await new Response(stream).text() });
        return;
      }

      if (history.kind === "attributes") {
        observe("result", {
          html: renderToString(
            jsx("div", {
              style: { color: "red", fontSize: 12 },
              tabIndex: 2,
              role: "note",
              "data-x": "1",
              "aria-label": "a",
            }),
          ),
        });
        return;
      }

      if (history.kind === "boolean-attrs") {
        observe("result", {
          html: renderToString(jsx("input", { disabled: false, checked: true })),
        });
        return;
      }

      if (history.kind === "innerHTML") {
        observe("result", {
          html: renderToString(jsx("div", { dangerouslySetInnerHTML: { __html: "<b>x</b>" } })),
        });
        return;
      }

      if (history.kind === "raw") {
        observe("result", {
          html: renderToString(jsx("div", { children: raw("<i>x</i>") })),
        });
        return;
      }

      if (history.kind === "plain") {
        const Plain = () => jsx("p", { children: "plain" });
        observe("result", { html: renderToString(jsx(Plain, {})) });
        return;
      }

      if (history.kind === "array") {
        observe("result", {
          html: renderToString(
            jsx("div", {
              children: [jsx("span", { children: "a" }), jsx("b", { children: "b" })],
            }),
          ),
        });
        return;
      }

      if (history.kind === "escape") {
        observe("result", {
          html: renderToString(jsx("div", { title: 'a"b', children: "<x>" })),
        });
        return;
      }

      if (history.kind === "html-for") {
        observe("result", {
          html: renderToString(jsx("label", { htmlFor: "x", children: "Name" })),
        });
        return;
      }

      if (history.kind === "ignored-events") {
        observe("result", {
          html: renderToString(
            jsx("button", {
              onClick: () => undefined,
              ref: () => undefined,
              children: "x",
            }),
          ),
        });
        return;
      }

      if (history.kind === "null") {
        observe("result", { html: renderToString(null) });
        return;
      }

      if (history.kind === "number") {
        observe("result", { html: renderToString(jsx("input", { value: 2 })) });
        return;
      }

      if (history.kind === "style-string") {
        observe("result", {
          html: renderToString(jsx("div", { style: "color:blue" })),
        });
        return;
      }

      if (history.kind === "element") {
        const tree = jsx("section", {
          id: "x",
          className: "box",
          children: [jsx("h1", { children: "Ramen" }), jsx("p", { children: "<hot>" })],
        });
        observe("result", { html: renderToString(tree) });
        return;
      }

      if (history.kind === "void") {
        const tree = jsx("input", { value: "x", disabled: true });
        observe("result", { html: renderToString(tree) });
        return;
      }

      const tree = jsx("ul", {
        children: [jsx("li", { children: "a" }), jsx("li", { children: "b" })],
      });
      observe("result", { html: renderToString(tree) });
    }),
  check: (_history, observations, expected) => {
    const observation = (checkpoint: string) =>
      observations.find((item) => item.checkpoint === checkpoint)?.value;
    const crash = differs("crash", "handle-ssr", observation("crash"), undefined);
    if (crash) {
      return crash;
    }
    const result = observation("result") as (SsrExpected & { error?: string }) | undefined;
    if (expected.errorContains) {
      const message = String(result?.error ?? "");
      if (!message.includes(expected.errorContains)) {
        return violation("result", "error text differs", "handle-ssr", {
          actual: message,
          expected: expected.errorContains,
        });
      }
      return pass;
    }
    return differs("result", "handle-ssr", result, expected) ?? pass;
  },
  calibrations: [
    {
      name: "wrong HTML",
      law: "handle-ssr",
      history: { enumerated: "setup component" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "result"
            ? {
                ...observation,
                value: { html: "<p>wrong</p>" },
              }
            : observation,
        ),
    },
  ],
  owns: ["src/server.ts", "src/internal/value.ts"],
});

type KeyedAction = { kind: "click"; id: string } | { kind: "order"; ids: string[] };

type KeyedHistory = {
  name: string;
  order: string[];
  actions: KeyedAction[];
};

const keyedHistories: KeyedHistory[] = [
  {
    name: "click keeps state",
    order: ["a", "b", "c"],
    actions: [{ kind: "click", id: "a" }],
  },
  {
    name: "reorder keeps state",
    order: ["a", "b", "c"],
    actions: [
      { kind: "click", id: "a" },
      { kind: "order", ids: ["c", "a", "b"] },
    ],
  },
  {
    name: "click after reorder",
    order: ["a", "b", "c"],
    actions: [
      { kind: "click", id: "a" },
      { kind: "order", ids: ["c", "a", "b"] },
      { kind: "click", id: "b" },
    ],
  },
  {
    name: "reverse and click",
    order: ["a", "b", "c"],
    actions: [
      { kind: "order", ids: ["b", "c", "a"] },
      { kind: "click", id: "c" },
      { kind: "order", ids: ["c", "b", "a"] },
    ],
  },
  {
    name: "two items swap",
    order: ["a", "b"],
    actions: [
      { kind: "click", id: "b" },
      { kind: "order", ids: ["b", "a"] },
      { kind: "click", id: "a" },
    ],
  },
  {
    name: "insert a keyed item",
    order: ["a", "b"],
    actions: [
      { kind: "click", id: "a" },
      { kind: "order", ids: ["a", "b", "c"] },
      { kind: "click", id: "c" },
    ],
  },
  {
    name: "remove a keyed item",
    order: ["a", "b", "c"],
    actions: [
      { kind: "click", id: "b" },
      { kind: "order", ids: ["a", "c"] },
    ],
  },
  {
    name: "remove and reinsert",
    order: ["a", "b"],
    actions: [
      { kind: "click", id: "a" },
      { kind: "order", ids: ["b"] },
      { kind: "order", ids: ["a", "b"] },
    ],
  },
];

oracleProperty<KeyedHistory, { snapshots: string[][] }>({
  id: "handle-keyed",
  law: {
    statement:
      "For every sequence of clicks and keyed reorders, each item component keeps its own count with its key, and the rendered order follows the parent's order.",
    authority:
      "README: keyed child components keep their state when children reorder; setup runs once per component instance.",
    limits:
      "This property covers one list of setup components with string keys. It does not cover keyed intrinsic elements, mixed keys, or fragment keys.",
  },
  histories: { enumerated: keyedHistories },
  label: (history) => history.name,
  model: (history) => {
    let counts = new Map<string, number>();
    let order = [...history.order];
    for (const id of order) {
      counts.set(id, 0);
    }
    const snapshots: string[][] = [order.map((id) => `${id}:${counts.get(id) ?? 0}`)];
    for (const action of history.actions) {
      if (action.kind === "click") {
        counts.set(action.id, (counts.get(action.id) ?? 0) + 1);
      } else {
        const nextCounts = new Map<string, number>();
        for (const id of action.ids) {
          nextCounts.set(id, counts.get(id) ?? 0);
        }
        counts = nextCounts;
        order = [...action.ids];
      }
      snapshots.push(order.map((id) => `${id}:${counts.get(id) ?? 0}`));
    }
    return { snapshots };
  },
  driver: (history, observe) =>
    guardDriver(observe, async () => {
      const Item = setup<{ id: string }>((handle) => {
        let count = 0;
        return () =>
          jsx("button", {
            children: `${handle.props.id}:${count}`,
            onClick: () => {
              count++;
              handle.update();
            },
          });
      });
      let setOrder: ((ids: string[]) => void) | undefined;
      const List = setup((handle) => {
        let order = [...history.order];
        setOrder = (ids) => {
          order = [...ids];
          handle.update();
        };
        return () =>
          jsx("div", {
            children: order.map((id) => jsx(Item, { id }, id)),
          });
      });

      const container = document.createElement("div");
      render(jsx(List, {}), container);
      await flush();

      const snapshots: string[][] = [];
      const snapshot = () => {
        snapshots.push(
          [...container.querySelectorAll("button")].map((button) => button.textContent ?? ""),
        );
      };
      snapshot();

      for (const action of history.actions) {
        if (action.kind === "click") {
          const button = [...container.querySelectorAll("button")].find((node) =>
            node.textContent?.startsWith(`${action.id}:`),
          ) as HTMLButtonElement | undefined;
          button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        } else {
          setOrder?.(action.ids);
        }
        await flush();
        snapshot();
      }

      observe("snapshots", snapshots);
    }),
  check: (_history, observations, expected) => {
    const observation = (checkpoint: string) =>
      observations.find((item) => item.checkpoint === checkpoint)?.value;
    return (
      differs("crash", "handle-keyed", observation("crash"), undefined) ??
      differs("snapshots", "handle-keyed", observation("snapshots"), expected.snapshots) ??
      pass
    );
  },
  calibrations: [
    {
      name: "wrong keyed order",
      law: "handle-keyed",
      history: { enumerated: "reorder keeps state" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "snapshots"
            ? {
                ...observation,
                value: [["wrong"]],
              }
            : observation,
        ),
    },
  ],
  owns: ["src/dom.ts"],
});

type TaskAction = "update" | "queueLate" | "unmount" | "queueAfterUnmount";

type TaskHistory = {
  name: string;
  queue: "setup" | "render";
  actions: TaskAction[];
};

const taskHistories: TaskHistory[] = [
  { name: "setup task", queue: "setup", actions: [] },
  { name: "render task", queue: "render", actions: [] },
  { name: "render task then update", queue: "render", actions: ["update"] },
  {
    name: "two updates",
    queue: "render",
    actions: ["update", "update"],
  },
  { name: "unmount after render", queue: "render", actions: ["unmount"] },
  {
    name: "setup then update then unmount",
    queue: "setup",
    actions: ["update", "unmount"],
  },
  {
    name: "late task then update",
    queue: "render",
    actions: ["queueLate", "update"],
  },
  {
    name: "late task then unmount",
    queue: "render",
    actions: ["queueLate", "unmount"],
  },
  {
    name: "queue after unmount",
    queue: "render",
    actions: ["unmount", "queueAfterUnmount"],
  },
];

type TaskRun = {
  label: string;
  text: string;
  abortedAtRun: boolean;
  signalAborted: boolean;
};

oracleProperty<TaskHistory, { runs: TaskRun[] }>({
  id: "handle-queue-task",
  law: {
    statement:
      "For every sequence of updates, late queues, and removal, queued tasks run once after the commit that owns them, see the committed text when not aborted, receive an aborted signal on the next render or removal, and a task queued after removal never runs.",
    authority:
      "README: queueTask runs after the next commit; the signal aborts on the next render or removal; tasks still queued at unmount run with an aborted signal; queueTask does nothing during server rendering.",
    limits:
      "This property covers DOM commits and removal. It does not cover task exceptions or server rendering.",
  },
  histories: { enumerated: taskHistories },
  label: (history) => history.name,
  model: (history) => {
    type Record = {
      label: string;
      text: string;
      generation: number;
      abortedAtRun: boolean;
    };
    const records: Record[] = [];
    let generation = 1;
    let removed = false;
    let late = false;

    records.push({
      label: history.queue === "setup" ? "setup" : "render-1",
      text: "0",
      generation,
      abortedAtRun: false,
    });

    for (const action of history.actions) {
      if (action === "update") {
        if (!removed) {
          generation++;
          if (late) {
            records.push({
              label: "late",
              text: String(generation - 1),
              generation,
              abortedAtRun: false,
            });
            late = false;
          }
          if (history.queue === "render") {
            records.push({
              label: `render-${generation}`,
              text: String(generation - 1),
              generation,
              abortedAtRun: false,
            });
          }
        }
      } else if (action === "queueLate") {
        if (!removed) {
          late = true;
        }
      } else if (action === "unmount") {
        if (!removed) {
          removed = true;
          if (late) {
            records.push({
              label: "late",
              text: "",
              generation,
              abortedAtRun: true,
            });
            late = false;
          }
        }
      }
    }

    return {
      runs: records.map((record) => ({
        label: record.label,
        text: record.text,
        abortedAtRun: record.abortedAtRun,
        signalAborted: record.abortedAtRun || removed || record.generation < generation,
      })),
    };
  },
  driver: (history, observe) =>
    guardDriver(observe, async () => {
      const container = document.createElement("div");
      const runs: Array<{
        label: string;
        text: string;
        abortedAtRun: boolean;
        signal: AbortSignal;
      }> = [];
      let refresh: (() => void) | undefined;
      let queueLate: (() => void) | undefined;
      let renderCount = 0;

      const App = setup((handle) => {
        const queue = (label: string) => {
          handle.queueTask((signal) => {
            runs.push({
              label,
              text: signal.aborted ? "" : (container.textContent ?? ""),
              abortedAtRun: signal.aborted,
              signal,
            });
          });
        };
        if (history.queue === "setup") {
          queue("setup");
        }
        refresh = () => {
          handle.update();
        };
        queueLate = () => {
          queue("late");
        };
        return () => {
          renderCount++;
          if (history.queue === "render") {
            queue(`render-${renderCount}`);
          }
          return jsx("p", { children: String(renderCount - 1) });
        };
      });

      const root = render(jsx(App, {}), container);
      await flush();

      for (const action of history.actions) {
        if (action === "update") {
          refresh?.();
        } else if (action === "queueLate") {
          queueLate?.();
        } else if (action === "unmount") {
          root.unmount();
        } else {
          queueLate?.();
        }
        await flush();
      }

      observe(
        "runs",
        runs.map((run) => ({
          label: run.label,
          text: run.text,
          abortedAtRun: run.abortedAtRun,
          signalAborted: run.signal.aborted,
        })),
      );
    }),
  check: (_history, observations, expected) => {
    const observation = (checkpoint: string) =>
      observations.find((item) => item.checkpoint === checkpoint)?.value;
    return (
      differs("crash", "handle-queue-task", observation("crash"), undefined) ??
      differs("runs", "handle-queue-task", observation("runs"), expected.runs) ??
      pass
    );
  },
  calibrations: [
    {
      name: "wrong task text",
      law: "handle-queue-task",
      history: { enumerated: "render task" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "runs"
            ? {
                ...observation,
                value: [
                  { label: "wrong", text: "wrong", abortedAtRun: false, signalAborted: false },
                ],
              }
            : observation,
        ),
    },
  ],
  owns: ["src/dom.ts"],
});

type DomCaseKind =
  | "attributes"
  | "input"
  | "style"
  | "innerHTML"
  | "void"
  | "fragment"
  | "plain"
  | "conditional"
  | "replacement"
  | "label"
  | "attribute-removal"
  | "innerHTML-switch"
  | "kind-transitions";

type DomCase = { name: string; kind: DomCaseKind };

const domCases: DomCase[] = [
  { name: "attributes add and remove", kind: "attributes" },
  { name: "input properties", kind: "input" },
  { name: "style object and string", kind: "style" },
  { name: "innerHTML and children", kind: "innerHTML" },
  { name: "void elements", kind: "void" },
  { name: "fragment arrays", kind: "fragment" },
  { name: "plain function components", kind: "plain" },
  { name: "conditional children", kind: "conditional" },
  { name: "root replacement", kind: "replacement" },
  { name: "label for attribute", kind: "label" },
  { name: "attribute removal", kind: "attribute-removal" },
  { name: "innerHTML cleans up components", kind: "innerHTML-switch" },
  { name: "node kind transitions", kind: "kind-transitions" },
];

const elementSnapshot = (container: Element, selector = "*"): unknown => {
  const el = container.querySelector(selector);
  if (!el) {
    return null;
  }
  return {
    tag: el.tagName,
    text: el.textContent ?? "",
    id: el.id || null,
    className: el.getAttribute("class"),
    title: el.getAttribute("title"),
    dataX: el.getAttribute("data-x"),
    dataY: el.getAttribute("data-y"),
    ariaLabel: el.getAttribute("aria-label"),
    for: el.getAttribute("for"),
    childTags: [...el.children].map((child) => child.tagName),
  };
};

oracleProperty<DomCase, { snapshots: unknown[] }>({
  id: "handle-dom-attributes",
  law: {
    statement:
      "For every sequence of attribute, style, input, innerHTML, void, fragment, plain-component, and replacement renders, the DOM exposes the latest values, removes attributes and listeners that disappeared, ignores children of void elements, and keeps text and child structure in the model order.",
    authority:
      "README: plain Hono JSX nodes render into the DOM; the renderer owns attributes, styles, values, void elements, fragments, and plain function components.",
    limits:
      "This property covers DOM properties and structure. It does not cover event dispatch, refs, task timing, or error paths.",
  },
  histories: { enumerated: domCases },
  label: (history) => history.name,
  model: (history) => {
    switch (history.kind) {
      case "attributes":
        return {
          snapshots: [
            {
              tag: "DIV",
              text: "hi",
              id: "app",
              className: "box",
              title: "hello",
              dataX: "1",
              dataY: null,
              ariaLabel: "label",
              for: null,
              childTags: ["SPAN"],
            },
            {
              tag: "DIV",
              text: "bye",
              id: "app2",
              className: "next",
              title: null,
              dataX: null,
              dataY: "2",
              ariaLabel: null,
              for: null,
              childTags: ["SPAN"],
            },
            {
              tag: "DIV",
              text: "text",
              id: "app2",
              className: null,
              title: null,
              dataX: null,
              dataY: null,
              ariaLabel: null,
              for: null,
              childTags: [],
            },
          ],
        };
      case "input":
        return {
          snapshots: [
            {
              value: "a",
              checked: true,
              disabled: true,
              placeholder: "p",
              type: "text",
            },
            {
              value: "b",
              checked: false,
              disabled: false,
              placeholder: null,
              type: null,
            },
            {
              value: "2",
              checked: false,
              disabled: false,
              placeholder: null,
              type: null,
            },
            {
              value: "",
              checked: false,
              disabled: false,
              placeholder: null,
              type: null,
            },
          ],
        };
      case "style":
        return {
          snapshots: ["color:red;font-size:12;--x:1", "color:blue", null, "--x:1;opacity:0.5"],
        };
      case "innerHTML":
        return {
          snapshots: [
            { html: "<b>bold</b>", childTags: ["B"], text: "bold" },
            { html: "<span>child</span>", childTags: ["SPAN"], text: "child" },
            { html: "<i>raw</i>", childTags: ["I"], text: "raw" },
            { html: "text", childTags: [], text: "text" },
          ],
        };
      case "void":
        return {
          snapshots: [
            { tag: "IMG", src: "a", alt: "b", childCount: 0, text: "" },
            { tag: "BR", src: null, alt: null, childCount: 0, text: "" },
          ],
        };
      case "fragment":
        return {
          snapshots: [
            { text: "ab", spans: 1, bs: 1 },
            { text: "c", spans: 0, bs: 1 },
            { text: "", spans: 0, bs: 0 },
          ],
        };
      case "plain":
        return {
          snapshots: [
            { tag: "P", text: "one" },
            { tag: "P", text: "two" },
            { tag: "SPAN", text: "two" },
          ],
        };
      case "conditional":
        return {
          snapshots: [
            { text: "a", spans: 1, bs: 0 },
            { text: "", spans: 0, bs: 0 },
            { text: "text", spans: 0, bs: 0 },
            { text: "b", spans: 0, bs: 1 },
          ],
        };
      case "replacement":
        return {
          snapshots: [
            { tag: "SECTION", text: "one" },
            { tag: "ARTICLE", text: "two" },
            { tag: "SPAN", text: "three" },
            { tag: "P", text: "four" },
            { text: "" },
          ],
        };
      case "label":
        return {
          snapshots: ["x", "y", null],
        };
      case "attribute-removal":
        return {
          snapshots: [
            {
              tag: "DIV",
              text: "one",
              id: "x",
              className: "a",
              title: "t",
              dataX: "1",
              dataY: null,
              ariaLabel: "a",
              for: null,
              childTags: ["SPAN"],
              style: "color:red",
            },
            {
              tag: "DIV",
              text: "two",
              id: "x",
              className: null,
              title: null,
              dataX: null,
              dataY: null,
              ariaLabel: null,
              for: null,
              childTags: ["SPAN"],
              style: null,
            },
            {
              tag: "DIV",
              text: "text",
              id: "x",
              className: null,
              title: null,
              dataX: null,
              dataY: null,
              ariaLabel: null,
              for: null,
              childTags: [],
              style: null,
            },
          ],
        };
      case "innerHTML-switch":
        return {
          snapshots: [
            { html: "<span>child</span>", text: "child", aborted: false },
            { html: "<b>x</b>", text: "x", aborted: true },
            { html: "<b>x</b>", text: "x", aborted: true },
            { html: "<span>again</span>", text: "again", aborted: true },
          ],
        };
      case "kind-transitions":
        return {
          snapshots: [
            { tag: "P", text: "text" },
            { tag: "SECTION", text: "a" },
            { tag: "B", text: "btext123" },
            { tag: "P", text: "plain" },
            { tag: "I", text: "setup" },
            { tag: null, text: "" },
            { tag: "ARTICLE", text: "article" },
            { tag: "SPAN", text: "setup-b" },
            { tag: "ARTICLE", text: "article2" },
            { tag: "ARTICLE", text: "article3" },
          ],
        };
    }
  },
  driver: (history, observe) =>
    guardDriver(observe, async () => {
      const container = document.createElement("div");
      const root = createRoot(container);
      const snapshots: unknown[] = [];
      const renderStep = async (vnode: Parameters<typeof root.render>[0]) => {
        root.render(vnode);
        await flush();
      };

      if (history.kind === "attributes") {
        await renderStep(
          jsx("div", {
            id: "app",
            className: "box",
            title: "hello",
            "data-x": "1",
            "aria-label": "label",
            children: jsx("span", { children: "hi" }),
          }),
        );
        snapshots.push(elementSnapshot(container, "div"));
        await renderStep(
          jsx("div", {
            id: "app2",
            className: "next",
            "data-y": "2",
            children: jsx("span", { children: "bye" }),
          }),
        );
        snapshots.push(elementSnapshot(container, "div"));
        await renderStep(jsx("div", { id: "app2", children: "text" }));
        snapshots.push(elementSnapshot(container, "div"));
      } else if (history.kind === "input") {
        await renderStep(
          jsx("input", {
            type: "text",
            value: "a",
            checked: true,
            disabled: true,
            placeholder: "p",
          }),
        );
        const input = () => container.querySelector("input") as HTMLInputElement;
        snapshots.push({
          value: input().value,
          checked: input().checked,
          disabled: input().disabled,
          placeholder: input().getAttribute("placeholder"),
          type: input().getAttribute("type"),
        });
        await renderStep(
          jsx("input", {
            value: "b",
            checked: false,
            disabled: false,
            placeholder: undefined,
          }),
        );
        snapshots.push({
          value: input().value,
          checked: input().checked,
          disabled: input().disabled,
          placeholder: input().getAttribute("placeholder"),
          type: input().getAttribute("type"),
        });
        await renderStep(jsx("input", { value: 2 }));
        snapshots.push({
          value: input().value,
          checked: input().checked,
          disabled: input().disabled,
          placeholder: input().getAttribute("placeholder"),
          type: input().getAttribute("type"),
        });
        await renderStep(jsx("input", {}));
        snapshots.push({
          value: input().value,
          checked: input().checked,
          disabled: input().disabled,
          placeholder: input().getAttribute("placeholder"),
          type: input().getAttribute("type"),
        });
      } else if (history.kind === "style") {
        await renderStep(
          jsx("div", {
            style: { color: "red", fontSize: 12, "--x": "1", display: null },
          }),
        );
        snapshots.push(container.firstElementChild?.getAttribute("style") ?? null);
        await renderStep(jsx("div", { style: "color:blue" }));
        snapshots.push(container.firstElementChild?.getAttribute("style") ?? null);
        await renderStep(jsx("div", {}));
        snapshots.push(container.firstElementChild?.getAttribute("style") ?? null);
        await renderStep(jsx("div", { style: { "--x": 1, opacity: 0.5 } }));
        snapshots.push(container.firstElementChild?.getAttribute("style") ?? null);
      } else if (history.kind === "innerHTML") {
        await renderStep(jsx("div", { dangerouslySetInnerHTML: { __html: "<b>bold</b>" } }));
        let el = container.firstElementChild as HTMLElement;
        snapshots.push({
          html: el.innerHTML,
          childTags: [...el.children].map((child) => child.tagName),
          text: el.textContent ?? "",
        });
        await renderStep(jsx("div", { children: jsx("span", { children: "child" }) }));
        el = container.firstElementChild as HTMLElement;
        snapshots.push({
          html: el.innerHTML,
          childTags: [...el.children].map((child) => child.tagName),
          text: el.textContent ?? "",
        });
        await renderStep(jsx("div", { innerHTML: "<i>raw</i>" }));
        el = container.firstElementChild as HTMLElement;
        snapshots.push({
          html: el.innerHTML,
          childTags: [...el.children].map((child) => child.tagName),
          text: el.textContent ?? "",
        });
        await renderStep(jsx("div", { children: "text" }));
        el = container.firstElementChild as HTMLElement;
        snapshots.push({
          html: el.innerHTML,
          childTags: [...el.children].map((child) => child.tagName),
          text: el.textContent ?? "",
        });
      } else if (history.kind === "void") {
        await renderStep(jsx("img", { src: "a", alt: "b", children: "ignored" }));
        let el = container.firstElementChild as HTMLElement;
        snapshots.push({
          tag: el.tagName,
          src: el.getAttribute("src"),
          alt: el.getAttribute("alt"),
          childCount: el.childElementCount,
          text: el.textContent ?? "",
        });
        await renderStep(jsx("br", {}));
        el = container.firstElementChild as HTMLElement;
        snapshots.push({
          tag: el.tagName,
          src: el.getAttribute("src"),
          alt: el.getAttribute("alt"),
          childCount: el.childElementCount,
          text: el.textContent ?? "",
        });
      } else if (history.kind === "fragment") {
        await renderStep(
          jsx("div", {
            children: [jsx("span", { children: "a" }), jsx("b", { children: "b" })],
          }),
        );
        snapshots.push({
          text: container.textContent ?? "",
          spans: container.querySelectorAll("span").length,
          bs: container.querySelectorAll("b").length,
        });
        await renderStep(jsx("div", { children: [jsx("b", { children: "c" })] }));
        snapshots.push({
          text: container.textContent ?? "",
          spans: container.querySelectorAll("span").length,
          bs: container.querySelectorAll("b").length,
        });
        await renderStep(jsx("div", { children: [] }));
        snapshots.push({
          text: container.textContent ?? "",
          spans: container.querySelectorAll("span").length,
          bs: container.querySelectorAll("b").length,
        });
      } else if (history.kind === "plain") {
        const Plain = (props: { text: string }) => jsx("p", { children: props.text });
        await renderStep(jsx(Plain, { text: "one" }));
        snapshots.push({
          tag: container.firstElementChild?.tagName,
          text: container.textContent ?? "",
        });
        await renderStep(jsx(Plain, { text: "two" }));
        snapshots.push({
          tag: container.firstElementChild?.tagName,
          text: container.textContent ?? "",
        });
        const PlainSpan = (props: { text: string }) => jsx("span", { children: props.text });
        await renderStep(jsx(PlainSpan, { text: "two" }));
        snapshots.push({
          tag: container.firstElementChild?.tagName,
          text: container.textContent ?? "",
        });
      } else if (history.kind === "conditional") {
        await renderStep(jsx("div", { children: jsx("span", { children: "a" }) }));
        snapshots.push({
          text: container.textContent ?? "",
          spans: container.querySelectorAll("span").length,
          bs: container.querySelectorAll("b").length,
        });
        await renderStep(jsx("div", { children: null }));
        snapshots.push({
          text: container.textContent ?? "",
          spans: container.querySelectorAll("span").length,
          bs: container.querySelectorAll("b").length,
        });
        await renderStep(jsx("div", { children: "text" }));
        snapshots.push({
          text: container.textContent ?? "",
          spans: container.querySelectorAll("span").length,
          bs: container.querySelectorAll("b").length,
        });
        await renderStep(jsx("div", { children: jsx("b", { children: "b" }) }));
        snapshots.push({
          text: container.textContent ?? "",
          spans: container.querySelectorAll("span").length,
          bs: container.querySelectorAll("b").length,
        });
      } else if (history.kind === "replacement") {
        await renderStep(jsx("section", { children: jsx("p", { children: "one" }) }));
        snapshots.push({
          tag: container.firstElementChild?.tagName,
          text: container.textContent ?? "",
        });
        await renderStep(jsx("article", { children: jsx("h1", { children: "two" }) }));
        snapshots.push({
          tag: container.firstElementChild?.tagName,
          text: container.textContent ?? "",
        });
        await renderStep(jsx("span", { children: "three" }));
        snapshots.push({
          tag: container.firstElementChild?.tagName,
          text: container.textContent ?? "",
        });
        const Plain = (props: { text: string }) => jsx("p", { children: props.text });
        await renderStep(jsx(Plain, { text: "four" }));
        snapshots.push({
          tag: container.firstElementChild?.tagName,
          text: container.textContent ?? "",
        });
        await renderStep(null);
        snapshots.push({ text: container.textContent ?? "" });
      } else if (history.kind === "attribute-removal") {
        await renderStep(
          jsx("div", {
            id: "x",
            className: "a",
            title: "t",
            style: { color: "red" },
            "data-x": "1",
            "aria-label": "a",
            children: jsx("span", { children: "one" }),
          }),
        );
        snapshots.push({
          ...(elementSnapshot(container, "div") as object),
          style: container.firstElementChild?.getAttribute("style"),
        });
        await renderStep(
          jsx("div", {
            id: "x",
            className: null,
            title: null,
            style: "",
            "data-x": null,
            "aria-label": null,
            children: jsx("span", { children: "two" }),
          }),
        );
        snapshots.push({
          ...(elementSnapshot(container, "div") as object),
          style: container.firstElementChild?.getAttribute("style"),
        });
        await renderStep(jsx("div", { id: "x", children: "text" }));
        snapshots.push({
          ...(elementSnapshot(container, "div") as object),
          style: container.firstElementChild?.getAttribute("style"),
        });
      } else if (history.kind === "innerHTML-switch") {
        let childSignal: AbortSignal | undefined;
        const Child = setup((handle) => {
          childSignal = handle.signal;
          return () => jsx("span", { children: "child" });
        });
        await renderStep(jsx("div", { children: jsx(Child, {}) }));
        let el = container.firstElementChild as HTMLElement;
        snapshots.push({
          html: el.innerHTML,
          text: el.textContent ?? "",
          aborted: childSignal?.aborted ?? false,
        });
        await renderStep(jsx("div", { dangerouslySetInnerHTML: { __html: "<b>x</b>" } }));
        el = container.firstElementChild as HTMLElement;
        snapshots.push({
          html: el.innerHTML,
          text: el.textContent ?? "",
          aborted: childSignal?.aborted ?? false,
        });
        await renderStep(jsx("div", { dangerouslySetInnerHTML: { __html: "<b>x</b>" } }));
        el = container.firstElementChild as HTMLElement;
        snapshots.push({
          html: el.innerHTML,
          text: el.textContent ?? "",
          aborted: childSignal?.aborted ?? false,
        });
        await renderStep(jsx("div", { children: jsx("span", { children: "again" }) }));
        el = container.firstElementChild as HTMLElement;
        snapshots.push({
          html: el.innerHTML,
          text: el.textContent ?? "",
          aborted: childSignal?.aborted ?? false,
        });
      } else if (history.kind === "kind-transitions") {
        const snapshot = () => ({
          tag: container.firstElementChild?.tagName ?? null,
          text: container.textContent ?? "",
        });
        const Plain = (props: { text: string }) => jsx("p", { children: props.text });
        const SetupA = setup(() => () => jsx("i", { children: "setup" }));
        const SetupB = setup(() => () => jsx("span", { children: "setup-b" }));

        await renderStep(jsx("p", { children: "text" }));
        snapshots.push(snapshot());
        await renderStep(jsx("section", { children: jsx("span", { children: "a" }) }));
        snapshots.push(snapshot());
        await renderStep([jsx("b", { children: "b" }), "text", jsx("i", { children: 123 })]);
        snapshots.push(snapshot());
        await renderStep(jsx(Plain, { text: "plain" }));
        snapshots.push(snapshot());
        await renderStep(jsx(SetupA, {}));
        snapshots.push(snapshot());
        await renderStep(null);
        snapshots.push(snapshot());
        await renderStep(jsx("article", { children: "article" }));
        snapshots.push(snapshot());
        await renderStep(jsx(SetupB, {}));
        snapshots.push(snapshot());
        await renderStep(jsx("article", { children: "article2" }));
        snapshots.push(snapshot());
        await renderStep(jsx("article", { key: "x", children: "article3" }));
        snapshots.push(snapshot());
      } else {
        await renderStep(jsx("label", { htmlFor: "x", children: "Name" }));
        snapshots.push(container.querySelector("label")?.getAttribute("for"));
        await renderStep(jsx("label", { for: "y", children: "Name" }));
        snapshots.push(container.querySelector("label")?.getAttribute("for"));
        await renderStep(jsx("label", { children: "Name" }));
        snapshots.push(container.querySelector("label")?.getAttribute("for"));
      }

      observe("snapshots", snapshots);
    }),
  check: (_history, observations, expected) => {
    const observation = (checkpoint: string) =>
      observations.find((item) => item.checkpoint === checkpoint)?.value;
    return (
      differs("crash", "handle-dom-attributes", observation("crash"), undefined) ??
      differs("snapshots", "handle-dom-attributes", observation("snapshots"), expected.snapshots) ??
      pass
    );
  },
  calibrations: [
    {
      name: "wrong attribute snapshot",
      law: "handle-dom-attributes",
      history: { enumerated: "attributes add and remove" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "snapshots"
            ? { ...observation, value: ["wrong"] }
            : observation,
        ),
    },
  ],
  owns: ["src/dom.ts"],
});

type EventCaseKind =
  | "click"
  | "input"
  | "capture"
  | "doubleclick"
  | "once-attribute"
  | "function-ref"
  | "object-ref"
  | "ref-without-cleanup"
  | "listener-cleanup"
  | "form-submit";

const eventCases: EventCaseKind[] = [
  "click",
  "input",
  "capture",
  "doubleclick",
  "once-attribute",
  "function-ref",
  "object-ref",
  "ref-without-cleanup",
  "listener-cleanup",
  "form-submit",
];

oracleProperty<EventCaseKind, { snapshots: unknown[] }>({
  id: "handle-dom-events",
  law: {
    statement:
      "For every event, ref, and submit case, the DOM calls the current handler, capture runs outside bubble, event aliases map to the browser event, lowercase once/online props stay attributes, refs receive the element and clear or clean up on replacement and removal, and a removed listener no longer runs.",
    authority:
      "README: handlers, refs, and roots follow DOM behavior; the renderer owns listeners and ref lifecycle.",
    limits:
      "This property covers a fixed set of DOM event and ref cases. It does not cover keyboard or pointer event aliases beyond double click, or passive listeners.",
  },
  histories: { enumerated: eventCases },
  label: (history) => history,
  model: (history) => {
    switch (history) {
      case "click":
        return { snapshots: [["A", "B"]] };
      case "input":
        return { snapshots: [["y"]] };
      case "capture":
        return { snapshots: [["capture", "bubble"]] };
      case "doubleclick":
        return { snapshots: [["double"]] };
      case "once-attribute":
        return { snapshots: [{ once: "yes", online: "" }] };
      case "function-ref":
        return {
          snapshots: [["set-a", "cleanup-a", "set-b", "cleanup-b"]],
        };
      case "object-ref":
        return { snapshots: [["SPAN"], [null]] };
      case "ref-without-cleanup":
        return { snapshots: [["I", null]] };
      case "listener-cleanup":
        return { snapshots: [[]] };
      case "form-submit":
        return { snapshots: [{ logs: ["submit"], defaultPrevented: true }] };
    }
  },
  driver: (history, observe) =>
    guardDriver(observe, async () => {
      const container = document.createElement("div");
      const root = createRoot(container);
      const logs: string[] = [];
      const snapshots: unknown[] = [];

      if (history === "click") {
        root.render(
          jsx("button", {
            onClick: () => logs.push("A"),
            children: "go",
          }),
        );
        await flush();
        (container.querySelector("button") as HTMLButtonElement).dispatchEvent(
          new MouseEvent("click", { bubbles: true }),
        );
        root.render(
          jsx("button", {
            onClick: () => logs.push("B"),
            children: "go",
          }),
        );
        await flush();
        (container.querySelector("button") as HTMLButtonElement).dispatchEvent(
          new MouseEvent("click", { bubbles: true }),
        );
        root.render(jsx("button", { children: "go" }));
        await flush();
        (container.querySelector("button") as HTMLButtonElement).dispatchEvent(
          new MouseEvent("click", { bubbles: true }),
        );
        snapshots.push([...logs]);
      } else if (history === "input") {
        root.render(
          jsx("input", {
            value: "x",
            onInput: (event: Event) => logs.push((event.target as HTMLInputElement).value),
          }),
        );
        await flush();
        const input = container.querySelector("input") as HTMLInputElement;
        input.value = "y";
        input.dispatchEvent(new Event("input", { bubbles: true }));
        snapshots.push([...logs]);
      } else if (history === "capture") {
        root.render(
          jsx("div", {
            onClickCapture: () => logs.push("capture"),
            children: jsx("button", {
              onClick: () => logs.push("bubble"),
              children: "go",
            }),
          }),
        );
        await flush();
        (container.querySelector("button") as HTMLButtonElement).dispatchEvent(
          new MouseEvent("click", { bubbles: true }),
        );
        snapshots.push([...logs]);
      } else if (history === "doubleclick") {
        root.render(
          jsx("button", {
            onDoubleClick: () => logs.push("double"),
            children: "go",
          }),
        );
        await flush();
        (container.querySelector("button") as HTMLButtonElement).dispatchEvent(
          new MouseEvent("dblclick", { bubbles: true }),
        );
        snapshots.push([...logs]);
      } else if (history === "once-attribute") {
        root.render(jsx("div", { once: "yes", online: true }));
        await flush();
        const el = container.firstElementChild as HTMLElement;
        snapshots.push({
          once: el.getAttribute("once"),
          online: el.getAttribute("online"),
        });
      } else if (history === "function-ref") {
        const calls: string[] = [];
        const refA = (el: Element | null) => {
          if (el) {
            calls.push("set-a");
          }
          return () => calls.push("cleanup-a");
        };
        const refB = (el: Element | null) => {
          if (el) {
            calls.push("set-b");
          }
          return () => calls.push("cleanup-b");
        };
        root.render(jsx("div", { ref: refA }));
        await flush();
        root.render(jsx("div", { ref: refB }));
        await flush();
        root.unmount();
        snapshots.push([...calls]);
      } else if (history === "object-ref") {
        const box: { current: Element | null } = { current: null };
        root.render(jsx("span", { ref: box }));
        await flush();
        snapshots.push([box.current?.tagName ?? null]);
        root.render(jsx("span", {}));
        await flush();
        snapshots.push([box.current?.tagName ?? null]);
      } else if (history === "ref-without-cleanup") {
        const values: Array<string | null> = [];
        const ref = (el: Element | null) => {
          values.push(el?.tagName ?? null);
        };
        root.render(jsx("i", { ref }));
        await flush();
        root.unmount();
        snapshots.push([...values]);
      } else if (history === "listener-cleanup") {
        root.render(
          jsx("button", {
            onClick: () => logs.push("clicked"),
            children: "go",
          }),
        );
        await flush();
        const button = container.querySelector("button") as HTMLButtonElement;
        root.unmount();
        button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        snapshots.push([...logs]);
      } else {
        root.render(
          jsx("form", {
            onSubmit: (event: SubmitEvent) => {
              event.preventDefault();
              logs.push("submit");
            },
            children: jsx("button", { type: "submit", children: "go" }),
          }),
        );
        await flush();
        const event = new Event("submit", {
          bubbles: true,
          cancelable: true,
        });
        (container.querySelector("form") as HTMLFormElement).dispatchEvent(event);
        snapshots.push({
          logs: [...logs],
          defaultPrevented: event.defaultPrevented,
        });
      }

      observe("snapshots", snapshots);
    }),
  check: (_history, observations, expected) => {
    const observation = (checkpoint: string) =>
      observations.find((item) => item.checkpoint === checkpoint)?.value;
    return (
      differs("crash", "handle-dom-events", observation("crash"), undefined) ??
      differs("snapshots", "handle-dom-events", observation("snapshots"), expected.snapshots) ??
      pass
    );
  },
  calibrations: [
    {
      name: "wrong event log",
      law: "handle-dom-events",
      history: { enumerated: "click" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "snapshots"
            ? { ...observation, value: [["wrong"]] }
            : observation,
        ),
    },
  ],
  owns: ["src/dom.ts"],
});

type RootCaseKind =
  | "root-reuse"
  | "render-clear"
  | "render-helper"
  | "options-none"
  | "options-some"
  | "setup-error"
  | "render-error"
  | "update-during-setup"
  | "update-during-render"
  | "update-after-unmount"
  | "named-update-error"
  | "plain-error"
  | "render-null"
  | "render-returns-root";

const rootCases: RootCaseKind[] = [
  "root-reuse",
  "render-clear",
  "render-helper",
  "options-none",
  "options-some",
  "setup-error",
  "render-error",
  "update-during-setup",
  "update-during-render",
  "update-after-unmount",
  "named-update-error",
  "plain-error",
  "render-null",
  "render-returns-root",
];

oracleProperty<RootCaseKind, { result: Record<string, unknown> }>({
  id: "handle-root-errors",
  law: {
    statement:
      "For every root, clearing, options, and error case, a root reuses its component instances, the first render clears the container, render() and unmount() manage cached roots, options warn only when non-empty, setup/render errors propagate, update() during setup warns and resolves after commit, update() during render throws with the component name, and update() after removal resolves aborted.",
    authority:
      "README: render() reuses a root, setup runs once, update() throws while rendering and after removal it resolves aborted, and createRoot options are not supported.",
    limits:
      "This property covers root lifecycle and update errors. It does not cover task exceptions or async render results.",
  },
  histories: { enumerated: rootCases },
  label: (history) => history,
  model: (history) => {
    switch (history) {
      case "root-reuse":
        return { result: { text: "1", setups: 1, empty: true } };
      case "render-clear":
        return { result: { text: "new" } };
      case "render-helper":
        return { result: { text: "two", setups: 1, empty: true } };
      case "options-none":
        return { result: { warnings: 0, text: "ok" } };
      case "options-some":
        return { result: { warnings: 1, text: "ok" } };
      case "setup-error":
        return { result: { error: "setup boom", text: "" } };
      case "render-error":
        return { result: { error: "render boom" } };
      case "update-during-setup":
        return { result: { text: "ok", warned: true, aborted: false } };
      case "update-during-render":
        return { result: { errorHasRendering: true } };
      case "update-after-unmount":
        return { result: { text: "", aborted: true, signalAborted: true } };
      case "named-update-error":
        return { result: { errorHasName: true } };
      case "plain-error":
        return { result: { error: "plain boom" } };
      case "render-null":
        return { result: { text: "" } };
      case "render-returns-root":
        return {
          result: {
            text: "second",
            empty: true,
            hasRender: true,
            hasUnmount: true,
          },
        };
    }
  },
  driver: (history, observe) =>
    guardDriver(observe, async () => {
      const container = document.createElement("div");
      const result: Record<string, unknown> = {};

      if (history === "root-reuse") {
        let setups = 0;
        const App = setup<{ value: string }>((handle) => {
          setups++;
          return () => jsx("p", { children: handle.props.value });
        });
        const root = createRoot(container);
        root.render(jsx(App, { value: "0" }));
        await flush();
        root.render(jsx(App, { value: "1" }));
        await flush();
        result.text = container.textContent;
        result.setups = setups;
        root.unmount();
        result.empty = container.textContent === "";
      } else if (history === "render-clear") {
        container.innerHTML = "<p>old</p>";
        render(jsx("p", { children: "new" }), container);
        await flush();
        result.text = container.textContent;
      } else if (history === "render-helper") {
        let setups = 0;
        const App = setup<{ value: string }>((handle) => {
          setups++;
          return () => jsx("p", { children: handle.props.value });
        });
        render(jsx(App, { value: "one" }), container);
        await flush();
        render(jsx(App, { value: "two" }), container);
        await flush();
        result.text = container.textContent;
        result.setups = setups;
        unmount(container);
        result.empty = container.textContent === "";
      } else if (history === "options-none") {
        const warnings: string[] = [];
        const original = console.warn;
        console.warn = (...args: unknown[]) => warnings.push(args.join(" "));
        try {
          const root = createRoot(container);
          root.render(jsx("p", { children: "ok" }));
          await flush();
          result.warnings = warnings.length;
          result.text = container.textContent;
        } finally {
          console.warn = original;
        }
      } else if (history === "options-some") {
        const warnings: string[] = [];
        const original = console.warn;
        console.warn = (...args: unknown[]) => warnings.push(args.join(" "));
        try {
          const root = createRoot(container, { foo: 1 } as never);
          root.render(jsx("p", { children: "ok" }));
          await flush();
          result.warnings = warnings.length;
          result.text = container.textContent;
        } finally {
          console.warn = original;
        }
      } else if (history === "setup-error") {
        const Bad = setup(() => {
          throw new Error("setup boom");
        });
        try {
          render(jsx(Bad, {}), container);
          result.error = "no throw";
        } catch (error) {
          result.error = error instanceof Error ? error.message : String(error);
        }
        result.text = container.textContent;
      } else if (history === "render-error") {
        const Bad = setup(() => {
          return () => {
            throw new Error("render boom");
          };
        });
        try {
          render(jsx(Bad, {}), container);
          result.error = "no throw";
        } catch (error) {
          result.error = error instanceof Error ? error.message : String(error);
        }
      } else if (history === "update-during-setup") {
        let promise: Promise<AbortSignal> | undefined;
        let warned = false;
        const original = console.warn;
        console.warn = () => {
          warned = true;
        };
        try {
          const App = setup((handle) => {
            promise = handle.updateAsync();
            return () => jsx("p", { children: "ok" });
          });
          render(jsx(App, {}), container);
          await flush();
        } finally {
          console.warn = original;
        }
        const signal = await promise!;
        result.text = container.textContent;
        result.warned = warned;
        result.aborted = signal.aborted;
      } else if (history === "update-during-render") {
        const App = setup((handle) => {
          return () => {
            handle.update();
            return jsx("p", { children: "never" });
          };
        });
        try {
          render(jsx(App, {}), container);
          result.errorHasRendering = false;
        } catch (error) {
          result.errorHasRendering = String(error).includes("rendering");
        }
      } else if (history === "update-after-unmount") {
        let update: (() => Promise<AbortSignal>) | undefined;
        let handleSignal: AbortSignal | undefined;
        const App = setup((handle) => {
          handleSignal = handle.signal;
          update = () => handle.updateAsync();
          return () => jsx("p", { children: "bye" });
        });
        const root = render(jsx(App, {}), container);
        root.unmount();
        await flush();
        const signal = await update!();
        result.text = container.textContent;
        result.aborted = signal.aborted;
        result.signalAborted = handleSignal?.aborted;
      } else if (history === "named-update-error") {
        function Named(handle: Handle) {
          return () => {
            handle.update();
            return jsx("p", { children: "never" });
          };
        }
        const App = setup(Named);
        try {
          render(jsx(App, {}), container);
          result.errorHasName = false;
        } catch (error) {
          result.errorHasName = String(error).includes("Named");
        }
      } else if (history === "plain-error") {
        const Plain = () => {
          throw new Error("plain boom");
        };
        try {
          render(jsx(Plain, {}), container);
          result.error = "no throw";
        } catch (error) {
          result.error = error instanceof Error ? error.message : String(error);
        }
      } else if (history === "render-null") {
        const root = render(jsx("p", { children: "x" }), container);
        await flush();
        root.render(null);
        await flush();
        result.text = container.textContent;
      } else {
        const App = setup<{ value: string }>((handle) => {
          return () => jsx("p", { children: handle.props.value });
        });
        const root = render(jsx(App, { value: "first" }), container);
        await flush();
        result.hasRender = typeof root.render === "function";
        result.hasUnmount = typeof root.unmount === "function";
        root.render(jsx(App, { value: "second" }));
        await flush();
        result.text = container.textContent;
        root.unmount();
        result.empty = container.textContent === "";
      }

      observe("result", result);
    }),
  check: (_history, observations, expected) => {
    const observation = (checkpoint: string) =>
      observations.find((item) => item.checkpoint === checkpoint)?.value;
    return (
      differs("crash", "handle-root-errors", observation("crash"), undefined) ??
      differs("result", "handle-root-errors", observation("result"), expected.result) ??
      pass
    );
  },
  calibrations: [
    {
      name: "wrong root error result",
      law: "handle-root-errors",
      history: { enumerated: "setup-error" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "result"
            ? { ...observation, value: { error: "wrong", text: "" } }
            : observation,
        ),
    },
  ],
  owns: ["src/dom.ts"],
});
