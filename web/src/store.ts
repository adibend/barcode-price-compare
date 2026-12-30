/** What the user saves on the device (localStorage). Lists also follow a signed-in account (sync.ts). */
import { isDeleted, type Deleted, type SyncedList } from './sync';

export interface ListItem {
  barcode: string;
  name: string;
  qty: number;
}

export interface ShoppingList {
  id: string;
  name: string;
  items: ListItem[];
  updated: string;
}

export interface Recent {
  barcode: string;
  name: string;
  cheapestChain: string;
  cheapest: number;
  spread: number;
}

export type Theme = 'system' | 'light' | 'dark';

export interface Settings {
  lang: 'he' | 'en' | null;
  theme: Theme;
  tourDone: boolean;
  /** Smaller chains are shown too. */
  moreChains?: boolean;
  /** The "install the app" hint was dismissed. */
  installSeen?: boolean;
  /** Cost of driving to one more supermarket, in shekels. */
  stopCost?: number;
}

const KEY = 'sal-chacham:v1';

interface Saved {
  lists: ShoppingList[];
  recent: Recent[];
  settings: Settings;
  /** Lists deleted here, so another device doesn't bring them back. */
  deleted: Deleted[];
  /** Prices this person saw for products the chains' files don't have: barcode -> chain -> price. */
  seen: Record<string, SeenPrice[]>;
}

export interface SeenPrice {
  chain: string;
  price: number;
  time: string;
}

function empty(): Saved {
  return { lists: [], recent: [], settings: { lang: null, theme: 'system', tourDone: false }, deleted: [], seen: {} };
}

export class Store {
  private data: Saved;

  constructor(private readonly storage: Storage = localStorage) {
    try {
      const raw = storage.getItem(KEY);
      this.data = raw ? { ...empty(), ...(JSON.parse(raw) as Saved) } : empty();
    } catch {
      this.data = empty();
    }
  }

  /** Called after a list changed on this device. */
  onListsChange: () => void = () => undefined;

  private save(): void {
    try {
      this.storage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      // Storage full or blocked (private browsing): the app goes on in memory.
    }
  }

  private listsChanged(): void {
    this.save();
    this.onListsChange();
  }

  /** Lists and deletions together, as the account stores them. */
  get synced(): SyncedList[] {
    return [...this.data.lists, ...this.data.deleted];
  }

  replaceSynced(all: SyncedList[]): void {
    this.data.lists = all.filter((l): l is ShoppingList => !isDeleted(l));
    this.data.deleted = all.filter(isDeleted);
    this.save();
  }

  seenPrices(barcode: string): SeenPrice[] {
    return this.data.seen[barcode] ?? [];
  }

  addSeenPrice(barcode: string, chain: string, price: number): void {
    this.data.seen[barcode] = [{ chain, price, time: new Date().toISOString() }, ...this.seenPrices(barcode).filter((p) => p.chain !== chain)];
    this.save();
  }

  get settings(): Settings {
    return this.data.settings;
  }

  updateSettings(change: Partial<Settings>): void {
    this.data.settings = { ...this.data.settings, ...change };
    this.save();
  }

  get recent(): Recent[] {
    return this.data.recent;
  }

  addRecent(entry: Recent): void {
    this.data.recent = [entry, ...this.data.recent.filter((r) => r.barcode !== entry.barcode)].slice(0, 20);
    this.save();
  }

  get lists(): ShoppingList[] {
    return this.data.lists;
  }

  list(id: string): ShoppingList | undefined {
    return this.data.lists.find((l) => l.id === id);
  }

  createList(name: string): ShoppingList {
    const list: ShoppingList = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, items: [], updated: new Date().toISOString() };
    this.data.lists.push(list);
    this.listsChanged();
    return list;
  }

  deleteList(id: string): void {
    this.data.lists = this.data.lists.filter((l) => l.id !== id);
    this.data.deleted.push({ id, updated: new Date().toISOString(), deleted: true });
    this.listsChanged();
  }

  /** Add one unit of a product (or a new line) and return the list. */
  addItem(listId: string, barcode: string, name: string): ShoppingList | undefined {
    const list = this.list(listId);
    if (!list) return undefined;
    const line = list.items.find((i) => i.barcode === barcode);
    if (line) line.qty += 1;
    else list.items.push({ barcode, name, qty: 1 });
    list.updated = new Date().toISOString();
    this.listsChanged();
    return list;
  }

  changeQty(listId: string, barcode: string, delta: number): void {
    const list = this.list(listId);
    const line = list?.items.find((i) => i.barcode === barcode);
    if (!list || !line) return;
    line.qty += delta;
    if (line.qty <= 0) list.items = list.items.filter((i) => i !== line);
    list.updated = new Date().toISOString();
    this.listsChanged();
  }
}
