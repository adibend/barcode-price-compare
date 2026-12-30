import { describe, expect, it } from 'vitest';
import type { Chain, Product } from '../../src/data';
import { splitBasket } from '../../src/split';

const chain = (id: string): Chain => ({ id, he: id, en: id, updated: '2026-12-21', products: 1 });
const A = chain('a');
const B = chain('b');
const C = chain('c');
const prod = (barcode: string, prices: Record<string, number>): Product =>
  ({ barcode, name: barcode, manufacturer: '', prices: Object.fromEntries(Object.entries(prices).map(([k, v]) => [k, [v, v, 1]])) });

describe('splitBasket', () => {
  it('splits when the saving beats the stop cost', () => {
    const products = new Map([
      ['1', prod('1', { a: 100, b: 150 })],
      ['2', prod('2', { a: 60, b: 30 })],
    ]);
    const r = splitBasket([{ barcode: '1', qty: 1 }, { barcode: '2', qty: 1 }], products, [A, B], 10);
    expect(r.single?.total).toBe(160);
    expect(r.split?.total).toBe(130);
    expect(r.saving).toBe(30);
    expect(r.net).toBe(20);
    expect(r.worth).toBe(true);
  });

  it('does not split for a small saving', () => {
    const products = new Map([
      ['1', prod('1', { a: 10, b: 12 })],
      ['2', prod('2', { a: 6, b: 4 })],
    ]);
    const r = splitBasket([{ barcode: '1', qty: 1 }, { barcode: '2', qty: 1 }], products, [A, B], 10);
    expect(r.saving).toBe(2);
    expect(r.worth).toBe(false);
  });

  it('marks a split as forced when no single chain has everything', () => {
    const products = new Map([
      ['1', prod('1', { a: 10 })],
      ['2', prod('2', { b: 5 })],
    ]);
    const r = splitBasket([{ barcode: '1', qty: 1 }, { barcode: '2', qty: 1 }], products, [A, B, C], 10);
    expect(r.forced).toBe(true);
    expect(r.split?.found).toBe(2);
  });

  it('uses quantities and picks the best pair of three chains', () => {
    const products = new Map([
      ['1', prod('1', { a: 10, b: 9, c: 5 })],
      ['2', prod('2', { a: 10, b: 4, c: 10 })],
    ]);
    const r = splitBasket([{ barcode: '1', qty: 4 }, { barcode: '2', qty: 3 }], products, [A, B, C], 10);
    expect(r.split?.stops.map((s) => s.chain.id).sort()).toEqual(['b', 'c']);
    expect(r.split?.total).toBe(32);
  });
});
