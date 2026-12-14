export type Photo = {
  name: string;
  url: string;
  width: number;
  height: number;
  authorId?: string;
};

export type Shop = {
  id: string;
  name: string;
  prefecture: string;
  photos: Photo[];
};

export type ShopInput = {
  name: string;
  prefecture: string;
  photoUrl?: string;
};

type ShopList = {
  shops: Shop[];
  total: number;
};

type ShopResponse = {
  shop: Shop;
};

class ApiError extends Error {}

const request = async <T>(url: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(url, init);
  const data = (await response.json().catch(() => null)) as { error?: string } | null;
  if (!response.ok) {
    throw new ApiError(data?.error ?? `Request failed with ${response.status}`);
  }
  return data as T;
};

const json = (input: ShopInput): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(input),
});

export const api = {
  list(query: string, signal?: AbortSignal): Promise<ShopList> {
    return request<ShopList>(`/api/shops?q=${encodeURIComponent(query)}`, {
      signal,
    });
  },
  create(input: ShopInput): Promise<ShopResponse> {
    return request<ShopResponse>("/api/shops", json(input));
  },
  update(id: string, input: ShopInput): Promise<ShopResponse> {
    return request<ShopResponse>(`/api/shops/${encodeURIComponent(id)}`, {
      ...json(input),
      method: "PATCH",
    });
  },
  remove(id: string): Promise<{ ok: true }> {
    return request<{ ok: true }>(`/api/shops/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },
  reset(): Promise<{ shops: Shop[] }> {
    return request<{ shops: Shop[] }>("/api/shops/reset", { method: "POST" });
  },
};
