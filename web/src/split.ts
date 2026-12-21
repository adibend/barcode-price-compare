/** Split a basket between two chains when the saving beats the cost of an extra stop. */
import type { BasketItem, Chain, Product } from './data';

export interface SplitStop<T extends BasketItem = BasketItem> {
  chain: Chain;
  items: T[];
  total: number;
}

export interface SplitPlan<T extends BasketItem = BasketItem> {
  stops: SplitStop<T>[];
  /** Units found across all stops. */
  found: number;
  /** Sum of the prices, without the cost of extra stops. */
  total: number;
}

export interface SplitResult<T extends BasketItem = BasketItem> {
  single: SplitPlan<T> | null;
  split: SplitPlan<T> | null;
  /** Saving on the products alone: single total minus split total. */
  saving: number;
  /** Saving after the cost of each extra stop. */
  net: number;
  /** True when splitting finds products the best single chain does not have. */
  forced: boolean;
  worth: boolean;
}

const round = (n: number) => Math.round(n * 100) / 100;

function plan<T extends BasketItem>(items: T[], products: Map<string, Product>, chains: Chain[]): SplitPlan<T> {
  const stops = new Map<string, SplitStop<T>>(chains.map((chain) => [chain.id, { chain, items: [], total: 0 }]));
  let found = 0;
  let total = 0;
  for (const item of items) {
    const prices = products.get(item.barcode)?.prices ?? {};
    let best: Chain | null = null;
    for (const chain of chains) {
      const price = prices[chain.id];
      if (price && (!best || price[0] < (prices[best.id] as [number, number, number])[0])) best = chain;
    }
    if (!best) continue;
    const cost = (prices[best.id] as [number, number, number])[0] * item.qty;
    const stop = stops.get(best.id) as SplitStop<T>;
    stop.items.push(item);
    stop.total = round(stop.total + cost);
    found += item.qty;
    total += cost;
  }
  return { stops: [...stops.values()].filter((s) => s.items.length > 0), found, total: round(total) };
}

/** Better plan: more units found first, then a lower price including stop costs. */
function better<T extends BasketItem>(a: SplitPlan<T>, b: SplitPlan<T> | null, stopCost: number): boolean {
  if (!b) return true;
  if (a.found !== b.found) return a.found > b.found;
  const cost = (p: SplitPlan<T>) => p.total + Math.max(0, p.stops.length - 1) * stopCost;
  return cost(a) < cost(b);
}

export function splitBasket<T extends BasketItem>(
  items: T[],
  products: Map<string, Product>,
  chains: Chain[],
  stopCost = 10,
): SplitResult<T> {
  let single: SplitPlan<T> | null = null;
  for (const chain of chains) {
    const p = plan(items, products, [chain]);
    if (p.found > 0 && better(p, single, stopCost)) single = p;
  }
  let split: SplitPlan<T> | null = null;
  for (let i = 0; i < chains.length; i++) {
    for (let j = i + 1; j < chains.length; j++) {
      const p = plan(items, products, [chains[i], chains[j]]);
      if (p.stops.length === 2 && better(p, split, stopCost)) split = p;
    }
  }
  if (!single || !split) return { single, split: null, saving: 0, net: 0, forced: false, worth: false };
  const forced = split.found > single.found;
  const saving = round(single.total - split.total);
  const net = round(saving - stopCost);
  return { single, split, saving, net, forced, worth: forced || net > 0 };
}
