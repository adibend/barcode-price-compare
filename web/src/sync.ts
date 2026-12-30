/** Shopping lists that follow the account to every device. Offline changes are kept and merged. */
import type { ShoppingList } from './store';

/** What is stored for a list that was deleted, so another device doesn't bring it back. */
export interface Deleted {
  id: string;
  updated: string;
  deleted: true;
}
export type SyncedList = ShoppingList | Deleted;

export const isDeleted = (l: SyncedList): l is Deleted => (l as Deleted).deleted === true;

const KEEP_DELETED_MS = 90 * 86_400_000;

/** Per list, the newest change wins (a deletion is a change too). Order: this device's, then new ones. */
export function mergeLists(mine: SyncedList[], theirs: SyncedList[], now = Date.now()): SyncedList[] {
  const out = new Map<string, SyncedList>();
  for (const l of [...mine, ...theirs]) {
    const old = out.get(l.id);
    if (!old || l.updated > old.updated) out.set(l.id, l);
  }
  return [...out.values()].filter((l) => !isDeleted(l) || now - Date.parse(l.updated) < KEEP_DELETED_MS);
}

/** Reads what the server stored; anything malformed is ignored rather than breaking the app. */
export function parseLists(data: string): SyncedList[] {
  try {
    const raw = JSON.parse(data || '[]') as SyncedList[];
    if (!Array.isArray(raw)) return [];
    return raw.filter((l) => typeof l?.id === 'string' && /^[\w-]{1,40}$/.test(l.id) && typeof l.updated === 'string' && (isDeleted(l) || (typeof l.name === 'string' && Array.isArray(l.items) && l.items.every((i) => /^\d{1,14}$/.test(String(i?.barcode)) && typeof i.name === 'string' && Number(i.qty) > 0))));
  } catch {
    return [];
  }
}
