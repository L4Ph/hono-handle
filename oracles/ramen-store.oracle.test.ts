import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { createRamenStore } from "../examples/ramen/server/store.js";
import type { Shop, ShopInput } from "../examples/ramen/server/store.js";

type Target = "a" | "b" | "latest";

type Action =
  | { kind: "list"; query?: string }
  | { kind: "get"; target: Target }
  | ({ kind: "create" } & ShopInput)
  | ({ kind: "update"; target: Target } & ShopInput)
  | { kind: "remove"; target: Target }
  | { kind: "reset" };

type History = {
  name: string;
  actions: Action[];
};

const histories: History[] = [
  {
    name: "list seed",
    actions: [{ kind: "list" }],
  },
  {
    name: "read seed",
    actions: [{ kind: "get", target: "a" }],
  },
  {
    name: "create then list",
    actions: [{ kind: "create", name: "Gamma", prefecture: "Osaka" }, { kind: "list" }],
  },
  {
    name: "create then update latest",
    actions: [
      { kind: "create", name: "Gamma", prefecture: "Osaka" },
      {
        kind: "update",
        target: "latest",
        name: "Gamma Renamed",
        prefecture: "Kyoto",
      },
      { kind: "get", target: "latest" },
    ],
  },
  {
    name: "create then remove latest",
    actions: [
      { kind: "create", name: "Gamma", prefecture: "Osaka" },
      { kind: "remove", target: "latest" },
      { kind: "get", target: "latest" },
    ],
  },
  {
    name: "update and remove seed",
    actions: [
      {
        kind: "update",
        target: "a",
        name: "Alpha Updated",
        prefecture: "Chiba",
      },
      { kind: "remove", target: "a" },
      { kind: "list" },
    ],
  },
  {
    name: "reset restores seed",
    actions: [
      { kind: "create", name: "Gamma", prefecture: "Osaka" },
      { kind: "update", target: "b", name: "Beta Updated", prefecture: "Saitama" },
      { kind: "reset" },
      { kind: "list" },
    ],
  },
  {
    name: "punctuation-only name",
    actions: [{ kind: "create", name: "!!!", prefecture: "Tokyo" }, { kind: "list" }],
  },
  {
    name: "photo lifecycle",
    actions: [
      {
        kind: "create",
        name: "Gamma",
        prefecture: "Osaka",
        photoUrl: "https://example.com/gamma.jpg",
      },
      { kind: "list" },
      {
        kind: "update",
        target: "latest",
        name: "Gamma",
        prefecture: "Osaka",
        photoUrl: "",
      },
      { kind: "get", target: "latest" },
    ],
  },
  {
    name: "search by prefecture",
    actions: [{ kind: "list", query: "kana" }],
  },
  {
    name: "search by name",
    actions: [{ kind: "list", query: "alph" }],
  },
  {
    name: "update a missing target",
    actions: [
      { kind: "remove", target: "b" },
      { kind: "update", target: "b", name: "Missing", prefecture: "Nowhere" },
    ],
  },
  {
    name: "remove missing seed",
    actions: [
      { kind: "remove", target: "b" },
      { kind: "remove", target: "b" },
      { kind: "get", target: "b" },
      { kind: "list" },
    ],
  },
];

type PhotoSummary = {
  name: string;
  url: string;
  width: number;
  height: number;
};

type Summary = {
  name: string;
  prefecture: string;
  photos: PhotoSummary[];
};

type Item = {
  key: string;
  name: string;
  prefecture: string;
  photoUrl?: string;
};

type Observation = {
  kind: string;
  value: unknown;
};

const seed: Shop[] = [
  { id: "a", name: "Alpha", prefecture: "Tokyo", photos: [] },
  { id: "b", name: "Beta", prefecture: "Kanagawa", photos: [] },
];

const summarize = (item: Item): Summary => ({
  name: item.name,
  prefecture: item.prefecture,
  photos: item.photoUrl
    ? [
        {
          name: "custom",
          url: item.photoUrl,
          width: 800,
          height: 600,
        },
      ]
    : [],
});

const slugFor = (name: string): string =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, "-")
    .replace(/^-+|-+$/g, "") || "shop";

oracleProperty<History, { observations: Observation[] }>({
  id: "ramen-store-crud",
  law: {
    statement:
      "For every sequence of list, read, create, update, delete, and reset actions, the Ramen store returns the model's items in newest-first order, applies updates only to the target, deletes only the target, filters lists by name or prefecture, keeps photo counts from the input, and reset restores the seed.",
    authority:
      "The example's REST contract in examples/ramen/README.md and the store implementation's public methods.",
    limits:
      "This property covers the in-memory store with valid inputs. It does not cover HTTP validation, HTTP status codes, or the Ramen API fetch/fallback path.",
  },
  histories: { enumerated: histories },
  label: (history) => history.name,
  model: (history) => {
    let items: Item[] = seed.map((shop) => ({
      key: shop.id,
      name: shop.name,
      prefecture: shop.prefecture,
    }));
    let created = 0;
    const createdKeys: string[] = [];
    const observations: Observation[] = [];

    const targetIndex = (target: Target): number => {
      if (target === "a" || target === "b") {
        return items.findIndex((item) => item.key === target);
      }
      const key = createdKeys.at(-1);
      return key ? items.findIndex((item) => item.key === key) : -1;
    };

    const summaries = (query = ""): Summary[] => {
      const search = query.trim().toLowerCase();
      const filtered = search
        ? items.filter(
            (item) =>
              item.name.toLowerCase().includes(search) ||
              item.prefecture.toLowerCase().includes(search),
          )
        : items;
      return filtered.map(summarize);
    };

    for (const action of history.actions) {
      if (action.kind === "list") {
        observations.push({
          kind: "list",
          value: summaries(action.query),
        });
      } else if (action.kind === "get") {
        const index = targetIndex(action.target);
        observations.push({
          kind: "get",
          value: index === -1 ? null : summarize(items[index]),
        });
      } else if (action.kind === "create") {
        created++;
        const key = `created-${created}`;
        createdKeys.push(key);
        const item: Item = {
          key,
          name: action.name,
          prefecture: action.prefecture,
          photoUrl: action.photoUrl,
        };
        items = [item, ...items];
        observations.push({
          kind: "create",
          value: {
            created: summarize(item),
            id: {
              prefix: `${slugFor(action.name)}-`,
              suffixLength: 6,
            },
            unique: true,
            list: summaries(),
          },
        });
      } else if (action.kind === "update") {
        const index = targetIndex(action.target);
        if (index === -1) {
          observations.push({
            kind: "update",
            value: { updated: null, list: summaries() },
          });
        } else {
          const current = items[index];
          const updated: Item = {
            ...current,
            name: action.name,
            prefecture: action.prefecture,
            photoUrl: action.photoUrl === undefined ? current.photoUrl : action.photoUrl,
          };
          items = items.map((item, i) => (i === index ? updated : item));
          observations.push({
            kind: "update",
            value: { updated: summarize(updated), list: summaries() },
          });
        }
      } else if (action.kind === "remove") {
        const index = targetIndex(action.target);
        const removed = index !== -1;
        if (removed) {
          items = items.filter((_, i) => i !== index);
        }
        observations.push({
          kind: "remove",
          value: { removed, list: summaries() },
        });
      } else {
        items = seed.map((shop) => ({
          key: shop.id,
          name: shop.name,
          prefecture: shop.prefecture,
        }));
        createdKeys.length = 0;
        observations.push({ kind: "reset", value: { list: summaries() } });
      }
    }

    return { observations };
  },
  driver: (history, observe) => {
    try {
      const store = createRamenStore(seed);
      const createdIds: string[] = [];
      const observations: Observation[] = [];

      const targetId = (target: Target): string | undefined => {
        if (target === "a" || target === "b") {
          return target;
        }
        return createdIds.at(-1);
      };

      for (const action of history.actions) {
        if (action.kind === "list") {
          observations.push({
            kind: "list",
            value: store.list(action.query).map((shop) => ({
              name: shop.name,
              prefecture: shop.prefecture,
              photos: shop.photos.map((photo) => ({
                name: photo.name,
                url: photo.url,
                width: photo.width,
                height: photo.height,
              })),
            })),
          });
        } else if (action.kind === "get") {
          const shop = store.get(targetId(action.target) ?? "");
          observations.push({
            kind: "get",
            value: shop
              ? {
                  name: shop.name,
                  prefecture: shop.prefecture,
                  photos: shop.photos.map((photo) => ({
                    name: photo.name,
                    url: photo.url,
                    width: photo.width,
                    height: photo.height,
                  })),
                }
              : null,
          });
        } else if (action.kind === "create") {
          const shop = store.create({
            name: action.name,
            prefecture: action.prefecture,
            photoUrl: action.photoUrl,
          });
          createdIds.push(shop.id);
          const lastDash = shop.id.lastIndexOf("-");
          observations.push({
            kind: "create",
            value: {
              id: {
                prefix: shop.id.slice(0, lastDash + 1),
                suffixLength: shop.id.length - lastDash - 1,
              },
              created: {
                name: shop.name,
                prefecture: shop.prefecture,
                photos: shop.photos.map((photo) => ({
                  name: photo.name,
                  url: photo.url,
                  width: photo.width,
                  height: photo.height,
                })),
              },
              unique: new Set(createdIds).size === createdIds.length,
              list: store.list().map((candidate) => ({
                name: candidate.name,
                prefecture: candidate.prefecture,
                photos: candidate.photos.map((photo) => ({
                  name: photo.name,
                  url: photo.url,
                  width: photo.width,
                  height: photo.height,
                })),
              })),
            },
          });
        } else if (action.kind === "update") {
          const shop = store.update(targetId(action.target) ?? "", {
            name: action.name,
            prefecture: action.prefecture,
            photoUrl: action.photoUrl,
          });
          observations.push({
            kind: "update",
            value: {
              updated: shop
                ? {
                    name: shop.name,
                    prefecture: shop.prefecture,
                    photos: shop.photos.map((photo) => ({
                      name: photo.name,
                      url: photo.url,
                      width: photo.width,
                      height: photo.height,
                    })),
                  }
                : null,
              list: store.list().map((candidate) => ({
                name: candidate.name,
                prefecture: candidate.prefecture,
                photos: candidate.photos.map((photo) => ({
                  name: photo.name,
                  url: photo.url,
                  width: photo.width,
                  height: photo.height,
                })),
              })),
            },
          });
        } else if (action.kind === "remove") {
          const removed = store.remove(targetId(action.target) ?? "");
          observations.push({
            kind: "remove",
            value: {
              removed,
              list: store.list().map((candidate) => ({
                name: candidate.name,
                prefecture: candidate.prefecture,
                photos: candidate.photos.map((photo) => ({
                  name: photo.name,
                  url: photo.url,
                  width: photo.width,
                  height: photo.height,
                })),
              })),
            },
          });
        } else {
          observations.push({
            kind: "reset",
            value: {
              list: store.reset().map((shop) => ({
                name: shop.name,
                prefecture: shop.prefecture,
                photos: shop.photos.map((photo) => ({
                  name: photo.name,
                  url: photo.url,
                  width: photo.width,
                  height: photo.height,
                })),
              })),
            },
          });
        }
      }

      observe("observations", observations);
      observe("crash", undefined);
    } catch (error) {
      observe("crash", String(error));
    }
  },
  check: (_history, observations, expected) => {
    const observation = (checkpoint: string) =>
      observations.find((item) => item.checkpoint === checkpoint)?.value;
    return (
      differs("crash", "ramen-store-crud", observation("crash"), undefined) ??
      differs(
        "observations",
        "ramen-store-crud",
        observation("observations"),
        expected.observations,
      ) ??
      pass
    );
  },
  calibrations: [
    {
      name: "wrong created item",
      law: "ramen-store-crud",
      history: { enumerated: "create then list" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "observations"
            ? {
                ...observation,
                value: [{ kind: "create", value: { created: null } }],
              }
            : observation,
        ),
    },
  ],
  owns: ["examples/ramen/server/store.ts"],
});
