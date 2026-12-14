/** @jsxImportSource hono-handle */
import type { Component } from "hono-handle";
import type { Child } from "hono/jsx";
import { api } from "./api.js";
import type { Shop, ShopInput } from "./api.js";

type Notify = (message: string) => void;

type ToastProviderProps = {
  notify: Notify;
  children?: Child;
};

const ToastProvider: Component<ToastProviderProps, Notify> = (handle) => {
  return () => {
    handle.context.set(handle.props.notify);
    return handle.props.children;
  };
};

const inputValue = (event: Event): string => (event.target as HTMLInputElement).value;

const copyId = async (id: string, notify: (message: string) => void): Promise<void> => {
  try {
    await navigator.clipboard.writeText(id);
    notify(`Copied ${id}`);
  } catch {
    notify("Could not copy the id");
  }
};

type ShopCardProps = {
  shop: Shop;
  selected: boolean;
  onSelect: (shop: Shop) => void;
  onEdit: (shop: Shop) => void;
  onDelete: (shop: Shop) => void;
};

const ShopCard: Component<ShopCardProps> = (handle) => {
  return () => {
    const { shop, selected } = handle.props;
    const notify = handle.context.get(ToastProvider) ?? (() => {});
    const photo = shop.photos[0];

    return (
      <article
        class={`shop-card${selected ? " is-selected" : ""}`}
        onClick={() => handle.props.onSelect(shop)}
      >
        <div class="shop-card__media">
          {photo ? (
            <img src={photo.url} alt={`${shop.name} ramen`} loading="lazy" />
          ) : (
            <div class="shop-card__placeholder" aria-hidden="true">
              🍜
            </div>
          )}
        </div>
        <div class="shop-card__body">
          <div class="shop-card__title">
            <h2>{shop.name}</h2>
            <span class="pill">{shop.prefecture}</span>
          </div>
          {photo?.authorId && <p class="credit">photo: {photo.authorId}</p>}
        </div>
        <div class="shop-card__actions">
          <button
            type="button"
            class="button button--small"
            onClick={(event) => {
              event.stopPropagation();
              handle.props.onEdit(shop);
            }}
          >
            Edit
          </button>
          <button
            type="button"
            class="button button--small button--ghost"
            onClick={(event) => {
              event.stopPropagation();
              void copyId(shop.id, notify);
            }}
          >
            Copy ID
          </button>
          <button
            type="button"
            class="button button--small button--danger"
            onClick={(event) => {
              event.stopPropagation();
              handle.props.onDelete(shop);
            }}
          >
            Delete
          </button>
        </div>
      </article>
    );
  };
};

type ShopDetailProps = {
  shop: Shop;
  onEdit: (shop: Shop) => void;
  onDelete: (shop: Shop) => void;
};

const ShopDetail: Component<ShopDetailProps> = (handle) => {
  return () => {
    const shop = handle.props.shop;
    const notify = handle.context.get(ToastProvider) ?? (() => {});
    const photo = shop.photos[0];

    return (
      <div class="detail">
        <div class="detail__media">
          {photo ? (
            <img src={photo.url} alt={`${shop.name} ramen`} />
          ) : (
            <div class="detail__placeholder" aria-hidden="true">
              🍜
            </div>
          )}
        </div>
        <p class="eyebrow">{shop.prefecture}</p>
        <h2>{shop.name}</h2>
        <p class="detail__id">
          id: <code>{shop.id}</code>
        </p>
        <div class="detail__actions">
          <button
            type="button"
            class="button button--primary"
            onClick={() => handle.props.onEdit(shop)}
          >
            Edit shop
          </button>
          <button type="button" class="button" onClick={() => void copyId(shop.id, notify)}>
            Copy ID
          </button>
          <button
            type="button"
            class="button button--danger"
            onClick={() => handle.props.onDelete(shop)}
          >
            Delete
          </button>
        </div>
        {photo?.authorId && <p class="credit">photo: {photo.authorId}</p>}
      </div>
    );
  };
};

type ShopFormProps = {
  shop: Shop | null;
  busy: boolean;
  onSave: (input: ShopInput) => void;
  onCancel: () => void;
};

const ShopForm: Component<ShopFormProps> = (handle) => {
  let name = handle.props.shop?.name ?? "";
  let prefecture = handle.props.shop?.prefecture ?? "";
  let photoUrl = handle.props.shop?.photos[0]?.url ?? "";
  let validation = "";
  const nameId = `shop-name-${handle.id}`;

  handle.queueTask(() => {
    const input = document.getElementById(nameId) as HTMLInputElement | null;
    input?.focus();
    input?.select();
  });

  return () => {
    const busy = handle.props.busy;
    return (
      <form
        class="shop-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) {
            validation = "Name is required.";
            handle.update();
            return;
          }
          if (!prefecture.trim()) {
            validation = "Prefecture is required.";
            handle.update();
            return;
          }
          validation = "";
          handle.props.onSave({
            name: name.trim(),
            prefecture: prefecture.trim(),
            photoUrl: photoUrl.trim(),
          });
        }}
      >
        <div class="form-heading">
          <div>
            <p class="eyebrow">{handle.props.shop ? "Edit shop" : "New shop"}</p>
            <h2>{handle.props.shop ? handle.props.shop.name : "Add a ramen shop"}</h2>
          </div>
          <button
            type="button"
            class="icon-button"
            aria-label="Close"
            onClick={() => handle.props.onCancel()}
          >
            ×
          </button>
        </div>

        <label class="field" for={nameId}>
          <span>Name</span>
          <input
            id={nameId}
            value={name}
            disabled={busy}
            placeholder="吉村家"
            onInput={(event) => {
              name = inputValue(event);
            }}
          />
        </label>
        <label class="field">
          <span>Prefecture</span>
          <input
            value={prefecture}
            disabled={busy}
            placeholder="神奈川県"
            onInput={(event) => {
              prefecture = inputValue(event);
            }}
          />
        </label>
        <label class="field">
          <span>
            Photo URL <small>optional</small>
          </span>
          <input
            value={photoUrl}
            disabled={busy}
            placeholder="https://…"
            onInput={(event) => {
              photoUrl = inputValue(event);
            }}
          />
        </label>

        {validation && (
          <p class="form-error" role="alert">
            {validation}
          </p>
        )}

        <div class="form-actions">
          <button type="submit" class="button button--primary" disabled={busy}>
            {busy ? "Saving…" : "Save shop"}
          </button>
          <button
            type="button"
            class="button"
            disabled={busy}
            onClick={() => handle.props.onCancel()}
          >
            Cancel
          </button>
        </div>
      </form>
    );
  };
};

type AppProps = {
  initialShops?: Shop[];
};

export const App: Component<AppProps> = (handle) => {
  let shops: Shop[] = handle.props.initialShops ?? [];
  let query = "";
  let loading = !handle.props.initialShops;
  let error = "";
  let selectedId: string | null = null;
  let editing: Shop | null = null;
  let formOpen = false;
  let busy = false;
  let toast = "";
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let request: AbortController | null = null;
  let loadVersion = 0;

  const notify = (message: string): void => {
    toast = message;
    if (toastTimer) {
      clearTimeout(toastTimer);
    }
    toastTimer = setTimeout(() => {
      toast = "";
      handle.update();
    }, 2400);
    handle.update();
  };

  const load = async (): Promise<void> => {
    request?.abort();
    const controller = new AbortController();
    request = controller;
    const version = ++loadVersion;
    loading = true;
    error = "";
    handle.update();

    try {
      const data = await api.list(query, controller.signal);
      if (version !== loadVersion) {
        return;
      }
      shops = data.shops;
      if (selectedId && !shops.some((shop) => shop.id === selectedId)) {
        selectedId = null;
      }
      if (editing && !shops.some((shop) => shop.id === editing?.id)) {
        editing = null;
        formOpen = false;
      }
    } catch (cause) {
      if (controller.signal.aborted) {
        return;
      }
      error = cause instanceof Error ? cause.message : "Could not load shops";
    } finally {
      if (version === loadVersion) {
        loading = false;
        handle.update();
      }
    }
  };

  const select = (shop: Shop): void => {
    selectedId = shop.id;
    editing = null;
    formOpen = false;
    handle.update();
  };

  const openCreate = (): void => {
    editing = null;
    formOpen = true;
    selectedId = null;
    error = "";
    handle.update();
  };

  const openEdit = (shop: Shop): void => {
    editing = shop;
    formOpen = true;
    selectedId = shop.id;
    error = "";
    handle.update();
  };

  const closeForm = (): void => {
    formOpen = false;
    editing = null;
    handle.update();
  };

  const save = async (input: ShopInput): Promise<void> => {
    busy = true;
    error = "";
    handle.update();
    try {
      if (editing) {
        const data = await api.update(editing.id, input);
        shops = shops.map((shop) => (shop.id === data.shop.id ? data.shop : shop));
        selectedId = data.shop.id;
        notify("Shop updated.");
      } else {
        const data = await api.create(input);
        shops = [data.shop, ...shops];
        selectedId = data.shop.id;
        notify("Shop created.");
      }
      formOpen = false;
      editing = null;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "Could not save the shop";
      notify(error);
    } finally {
      busy = false;
      handle.update();
    }
  };

  const remove = async (shop: Shop): Promise<void> => {
    if (!window.confirm(`Delete ${shop.name}?`)) {
      return;
    }
    busy = true;
    handle.update();
    try {
      await api.remove(shop.id);
      shops = shops.filter((candidate) => candidate.id !== shop.id);
      if (selectedId === shop.id) {
        selectedId = null;
      }
      if (editing?.id === shop.id) {
        editing = null;
        formOpen = false;
      }
      notify("Shop deleted.");
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "Could not delete the shop");
    } finally {
      busy = false;
      handle.update();
    }
  };

  const reset = async (): Promise<void> => {
    if (!window.confirm("Restore the original Ramen API data?")) {
      return;
    }
    busy = true;
    error = "";
    handle.update();
    try {
      const data = await api.reset();
      shops = data.shops;
      query = "";
      selectedId = null;
      editing = null;
      formOpen = false;
      notify("Restored the original ramen data.");
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "Could not restore data";
      notify(error);
    } finally {
      busy = false;
      handle.update();
    }
  };

  const onSearch = (value: string): void => {
    query = value;
    if (searchTimer) {
      clearTimeout(searchTimer);
    }
    searchTimer = setTimeout(() => {
      void load();
    }, 220);
  };

  handle.signal.addEventListener("abort", () => {
    request?.abort();
    if (toastTimer) {
      clearTimeout(toastTimer);
    }
    if (searchTimer) {
      clearTimeout(searchTimer);
    }
  });

  handle.queueTask((signal) => {
    if (!signal.aborted && !handle.props.initialShops) {
      void load();
    }
  });

  return () => {
    const selected = selectedId ? (shops.find((shop) => shop.id === selectedId) ?? null) : null;
    const prefectures = new Set(shops.map((shop) => shop.prefecture)).size;

    return (
      <ToastProvider notify={notify}>
        <div class="app">
          <header class="hero">
            <div class="hero__copy">
              <p class="eyebrow">hono-handle example</p>
              <h1>
                <span aria-hidden="true">🍜</span> Ramen CRUD
              </h1>
              <p class="lede">
                Declarative UI, imperative updates. Browse shops from the Ramen API, then create,
                edit, and delete your own.
              </p>
            </div>
            <div class="hero__stats">
              <div class="stat">
                <strong>{shops.length}</strong>
                <span>shops</span>
              </div>
              <div class="stat">
                <strong>{prefectures}</strong>
                <span>prefectures</span>
              </div>
            </div>
          </header>

          <section class="toolbar">
            <label class="search">
              <span class="search__icon" aria-hidden="true">
                ⌕
              </span>
              <input
                type="search"
                value={query}
                placeholder="Search by name or prefecture"
                onInput={(event) => onSearch(inputValue(event))}
              />
            </label>
            <div class="toolbar__actions">
              <button
                type="button"
                class="button button--primary"
                onClick={openCreate}
                disabled={busy}
              >
                + New shop
              </button>
              <button type="button" class="button" onClick={() => void reset()} disabled={busy}>
                Reset data
              </button>
            </div>
          </section>

          {error && (
            <div class="banner banner--error" role="alert">
              {error}
            </div>
          )}

          <main class="layout">
            <section class="list" aria-busy={loading ? "true" : "false"}>
              {loading && shops.length === 0 ? (
                <div class="empty">
                  <span class="empty__emoji" aria-hidden="true">
                    🍥
                  </span>
                  <p>Loading ramen…</p>
                </div>
              ) : shops.length === 0 ? (
                <div class="empty">
                  <span class="empty__emoji" aria-hidden="true">
                    🥢
                  </span>
                  <p>No shops match “{query}”.</p>
                </div>
              ) : (
                shops.map((shop) => (
                  <ShopCard
                    key={shop.id}
                    shop={shop}
                    selected={shop.id === selectedId}
                    onSelect={select}
                    onEdit={openEdit}
                    onDelete={remove}
                  />
                ))
              )}
            </section>

            <aside class="panel">
              {formOpen ? (
                <ShopForm
                  key={editing?.id ?? "new"}
                  shop={editing}
                  busy={busy}
                  onSave={save}
                  onCancel={closeForm}
                />
              ) : selected ? (
                <ShopDetail shop={selected} onEdit={openEdit} onDelete={remove} />
              ) : (
                <div class="panel__empty">
                  <span class="panel__emoji" aria-hidden="true">
                    🍜
                  </span>
                  <h2>Pick a shop</h2>
                  <p>Select a card to see its details, or create a new shop.</p>
                </div>
              )}
            </aside>
          </main>

          <footer class="footer">
            <span>
              Powered by{" "}
              <a href="https://github.com/yusukebe/ramen-api" target="_blank" rel="noreferrer">
                Ramen API
              </a>
              .
            </span>
            <span>Photos are CC/BY. Photo credits are shown on each card.</span>
          </footer>

          {toast && (
            <div class="toast" role="status">
              {toast}
            </div>
          )}
        </div>
      </ToastProvider>
    );
  };
};
