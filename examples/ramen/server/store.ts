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

export type RamenStore = {
  list(query?: string): Shop[];
  get(id: string): Shop | undefined;
  create(input: ShopInput): Shop;
  update(id: string, input: ShopInput): Shop | undefined;
  remove(id: string): boolean;
  reset(): Shop[];
};

const clone = <T>(value: T): T => structuredClone(value);

const makeId = (name: string): string => {
  const base =
    name
      .trim()
      .toLowerCase()
      .replace(/[^\p{Letter}\p{Number}]+/gu, "-")
      .replace(/^-+|-+$/g, "") || "shop";
  return `${base}-${crypto.randomUUID().slice(0, 6)}`;
};

const photosFor = (photoUrl: string | undefined, existing: Photo[] = []): Photo[] => {
  if (photoUrl === undefined) {
    return clone(existing);
  }
  if (photoUrl === "") {
    return [];
  }
  return [{ name: "custom", url: photoUrl, width: 800, height: 600 }];
};

export const createRamenStore = (seed: Shop[]): RamenStore => {
  const initial = clone(seed);
  let shops = clone(seed);

  return {
    list(query = "") {
      const search = query.trim().toLowerCase();
      const filtered = search
        ? shops.filter(
            (shop) =>
              shop.name.toLowerCase().includes(search) ||
              shop.prefecture.toLowerCase().includes(search),
          )
        : shops;
      return clone(filtered);
    },
    get(id) {
      const shop = shops.find((candidate) => candidate.id === id);
      return shop ? clone(shop) : undefined;
    },
    create(input) {
      const shop: Shop = {
        id: makeId(input.name),
        name: input.name,
        prefecture: input.prefecture,
        photos: photosFor(input.photoUrl),
      };
      shops = [shop, ...shops];
      return clone(shop);
    },
    update(id, input) {
      const index = shops.findIndex((candidate) => candidate.id === id);
      if (index === -1) {
        return undefined;
      }
      const current = shops[index];
      const shop: Shop = {
        ...current,
        name: input.name,
        prefecture: input.prefecture,
        photos: photosFor(input.photoUrl, current.photos),
      };
      shops = shops.map((candidate, i) => (i === index ? shop : candidate));
      return clone(shop);
    },
    remove(id) {
      const exists = shops.some((candidate) => candidate.id === id);
      if (!exists) {
        return false;
      }
      shops = shops.filter((candidate) => candidate.id !== id);
      return true;
    },
    reset() {
      shops = clone(initial);
      return clone(shops);
    },
  };
};
