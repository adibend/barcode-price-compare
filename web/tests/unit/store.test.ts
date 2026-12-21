import { describe, expect, it } from 'vitest';
import { Store } from '../../src/store';
import { newer } from '../../src/update';
import { israeliDate, setLang, shekel, t } from '../../src/i18n';

describe('Store', () => {
  it('adds, counts and removes list items and survives a reload', () => {
    localStorage.clear();
    const store = new Store();
    const list = store.createList('קניות');
    store.addItem(list.id, '7290000066325', 'במבה');
    store.addItem(list.id, '7290000066325', 'במבה');
    store.addItem(list.id, '7290000042435', 'חלב');
    expect(store.list(list.id)?.items.map((i) => i.qty)).toEqual([2, 1]);
    store.changeQty(list.id, '7290000042435', -1);
    const again = new Store();
    expect(again.list(list.id)?.items).toHaveLength(1);
  });

  it('keeps the 20 most recent scans, newest first, without duplicates', () => {
    localStorage.clear();
    const store = new Store();
    for (let i = 0; i < 25; i++) store.addRecent({ barcode: String(i), name: '', cheapestChain: 'a', cheapest: 1, spread: 0 });
    store.addRecent({ barcode: '10', name: '', cheapestChain: 'a', cheapest: 1, spread: 0 });
    expect(store.recent).toHaveLength(20);
    expect(store.recent[0].barcode).toBe('10');
    expect(store.recent.filter((r) => r.barcode === '10')).toHaveLength(1);
  });
});

describe('versions and formats', () => {
  it('compares versions number by number', () => {
    expect(newer('1.0.10', '1.0.9')).toBe(true);
    expect(newer('1.0.0', '1.0.0')).toBe(false);
    expect(newer('0.9.9', '1.0.0')).toBe(false);
  });

  it('formats shekels and Israeli dates', () => {
    expect(shekel(4)).toBe('₪4.00');
    expect(israeliDate('2026-12-21T04:00:00+00:00')).toBe('21.12.2026, 06:00');
    expect(israeliDate('2026-12-21T04:00:00+00:00', false)).toBe('21.12.2026');
  });

  it('switches language and direction', () => {
    setLang('en');
    expect(document.documentElement.dir).toBe('ltr');
    expect(t('items', { n: 3 })).toBe('3 products');
    setLang('he');
    expect(document.documentElement.dir).toBe('rtl');
    expect(t('items', { n: 3 })).toBe('3 מוצרים');
  });
});
