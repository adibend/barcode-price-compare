/** Price data: small static JSON files made by data_pipeline/export_web.py. */
import type { Stores } from './geo';

export interface Chain {
  id: string;
  he: string;
  en: string;
  updated: string;
  products: number;
  /** A smaller chain, shown when the person asks for more chains. */
  more?: boolean;
}

export interface Meta {
  generated_at: string;
  products: number;
  chains: Chain[];
}

/** A price that went down: [barcode, name, chain, old, new, day it was seen]. Made by data_pipeline/drops.py. */
export type Drop = [string, string, string, number, number, string];

/** [low, high, stores] */
export type ChainPrice = [number, number, number];

export interface Product {
  barcode: string;
  name: string;
  manufacturer: string;
  prices: Record<string, ChainPrice>;
}

type ShardRow = [string, string, Record<string, ChainPrice>];

declare const __REMOTE_DATA__: boolean;
declare const __SITE__: string;

export function dataBase(): string {
  return __REMOTE_DATA__ ? `${__SITE__}data/` : new URL('data/', document.baseURI).href;
}

/** Keep digits only and drop leading zeros, exactly like the pipeline does. */
export function normalizeBarcode(code: string): string | null {
  const digits = code.replace(/\D/g, '').replace(/^0+/, '');
  return digits.length >= 7 ? digits : null;
}

export function shardOf(barcode: string): string {
  return barcode.slice(-2).padStart(2, '0');
}

export class PriceData {
  private meta?: Promise<Meta>;
  private shards = new Map<string, Promise<Record<string, ShardRow>>>();
  private names?: Promise<[string, string][]>;

  constructor(private readonly base: string = dataBase(), private readonly fetcher: typeof fetch = (...a) => fetch(...a)) {}

  private async json<T>(path: string): Promise<T> {
    const response = await this.fetcher(this.base + path, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    return (await response.json()) as T;
  }

  loadMeta(): Promise<Meta> {
    this.meta ??= this.json<Meta>('meta.json').catch((error) => {
      this.meta = undefined;
      throw error;
    });
    return this.meta;
  }

  private shard(key: string): Promise<Record<string, ShardRow>> {
    let shard = this.shards.get(key);
    if (!shard) {
      shard = this.json<Record<string, ShardRow>>(`p/${key}.json`).catch((error) => {
        this.shards.delete(key);
        throw error;
      });
      this.shards.set(key, shard);
    }
    return shard;
  }

  private storesFile?: Promise<Stores | null>;

  /** Branch locations, or null when the site has none yet. */
  stores(): Promise<Stores | null> {
    this.storesFile ??= this.json<Stores>('stores.json').catch(() => {
      this.storesFile = undefined;
      return null;
    });
    return this.storesFile;
  }

  private dropsFile?: Promise<Drop[]>;

  /** Price drops of the last week, biggest first; empty when the site has none yet. */
  drops(): Promise<Drop[]> {
    this.dropsFile ??= this.json<{ drops: Drop[] }>('drops.json')
      .then((f) => f.drops)
      .catch(() => {
        this.dropsFile = undefined;
        return [];
      });
    return this.dropsFile;
  }

  async product(code: string): Promise<Product | null> {
    const barcode = normalizeBarcode(code);
    if (!barcode) return null;
    const row = (await this.shard(shardOf(barcode)))[barcode];
    if (!row) return null;
    return { barcode, name: row[0], manufacturer: row[1], prices: row[2] };
  }

  async search(query: string, limit = 20): Promise<[string, string][]> {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    this.names ??= this.json<[string, string][]>('names.json').catch((error) => {
      this.names = undefined;
      throw error;
    });
    const names = await this.names;
    const hits: [string, string][] = [];
    for (const entry of names) {
      const name = entry[1].toLowerCase();
      if (words.every((w) => name.includes(w))) {
        hits.push(entry);
        if (hits.length >= limit) break;
      }
    }
    return hits;
  }
}

/** Hours since the prices were last refreshed. */
export const ageHours = (meta: Meta, now = Date.now()): number => (now - Date.parse(meta.generated_at)) / 3_600_000;
/** The daily job runs once a day; past this, the app says the prices are old. */
export const STALE_HOURS = 48;

export interface ChainRow {
  chain: Chain;
  price: ChainPrice | null;
}

/** Chains for one product, cheapest first; chains without the product last. */
export function rankChains(product: Product, chains: Chain[]): ChainRow[] {
  const rows = chains.map((chain) => ({ chain, price: product.prices[chain.id] ?? null }));
  return rows.sort((a, b) => {
    if (!a.price && !b.price) return 0;
    if (!a.price) return 1;
    if (!b.price) return -1;
    return a.price[0] - b.price[0];
  });
}

/** Difference between the cheapest and dearest chain, in shekels and percent. */
export function spread(product: Product, chains?: Chain[]): { amount: number; percent: number } | null {
  const lows = Object.entries(product.prices)
    .filter(([id]) => !chains || chains.some((c) => c.id === id))
    .map(([, p]) => p[0]);
  if (lows.length < 2) return null;
  const min = Math.min(...lows);
  const max = Math.max(...lows);
  return { amount: max - min, percent: min > 0 ? Math.round(((max - min) / min) * 100) : 0 };
}

export interface BasketItem {
  barcode: string;
  qty: number;
}

export interface BasketTotal {
  chain: Chain;
  total: number;
  found: number;
  items: number;
}

/**
 * Total each chain's basket at its lowest known price. Chains that carry more
 * of the items rank first, then the cheaper total, so a chain doesn't "win"
 * just because it is missing the expensive products.
 */
export function compareBasket(items: BasketItem[], products: Map<string, Product>, chains: Chain[]): BasketTotal[] {
  const units = items.reduce((sum, item) => sum + item.qty, 0);
  return chains
    .map((chain) => {
      let total = 0;
      let found = 0;
      for (const item of items) {
        const price = products.get(item.barcode)?.prices[chain.id];
        if (price) {
          total += price[0] * item.qty;
          found += item.qty;
        }
      }
      return { chain, total: Math.round(total * 100) / 100, found, items: units };
    })
    .filter((row) => row.found > 0)
    .sort((a, b) => b.found - a.found || a.total - b.total);
}
