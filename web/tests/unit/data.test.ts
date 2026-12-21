import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareBasket, normalizeBarcode, PriceData, rankChains, shardOf, spread, type Chain, type Product } from '../../src/data';

const fixtureFetch = (async (url: string) => {
  const path = String(url).replace('fixture:', '');
  try {
    const body = readFileSync(`tests/fixtures/data/${path}`, 'utf8');
    return new Response(body, { status: 200 });
  } catch {
    return new Response('', { status: 404 });
  }
}) as unknown as typeof fetch;

const chains: Chain[] = [
  { id: 'a', he: 'א', en: 'A', updated: '', products: 1 },
  { id: 'b', he: 'ב', en: 'B', updated: '', products: 1 },
  { id: 'c', he: 'ג', en: 'C', updated: '', products: 1 },
];

describe('barcodes', () => {
  it('keeps digits, drops leading zeros, rejects short codes', () => {
    expect(normalizeBarcode('07290000066325')).toBe('7290000066325');
    expect(normalizeBarcode(' 729-000-0066325 ')).toBe('7290000066325');
    expect(normalizeBarcode('123')).toBeNull();
  });

  it('shards by the last two digits', () => {
    expect(shardOf('7290000066325')).toBe('25');
  });
});

describe('PriceData with the fixture files', () => {
  const data = new PriceData('fixture:', fixtureFetch);

  it('finds a product and its price at every chain', async () => {
    const product = await data.product('7290000066325');
    expect(product?.name).toBe('במבה אסם 80 גרם');
    expect(product?.prices.rami_levy[0]).toBe(4);
    expect(Object.keys(product!.prices)).toHaveLength(4);
  });

  it('returns null for an unknown barcode', async () => {
    expect(await data.product('7290099999999')).toBeNull();
  });

  it('searches names by every word', async () => {
    const hits = await data.search('תנובה 3%');
    expect(hits.map((h) => h[0])).toEqual(['7290000042435']);
  });

  it('reads chain dates from meta', async () => {
    const meta = await data.loadMeta();
    expect(meta.chains.find((c) => c.id === 'victory')?.updated).toBe('2026-12-20T04:00:00+00:00');
  });
});

describe('comparing', () => {
  const product: Product = { barcode: '1', name: 'x', manufacturer: '', prices: { a: [5, 5, 1], b: [4, 4.5, 2] } };

  it('ranks chains cheapest first and puts missing chains last', () => {
    expect(rankChains(product, chains).map((r) => r.chain.id)).toEqual(['b', 'a', 'c']);
  });

  it('measures the spread between chains', () => {
    expect(spread(product)).toEqual({ amount: 1, percent: 25 });
    expect(spread({ ...product, prices: { a: [5, 5, 1] } })).toBeNull();
  });

  it('ranks baskets by items found, then by total', () => {
    const products = new Map<string, Product>([
      ['1', { barcode: '1', name: '', manufacturer: '', prices: { a: [10, 10, 1], b: [9, 9, 1], c: [1, 1, 1] } }],
      ['2', { barcode: '2', name: '', manufacturer: '', prices: { a: [5, 5, 1], b: [7, 7, 1] } }],
    ]);
    const totals = compareBasket([{ barcode: '1', qty: 2 }, { barcode: '2', qty: 1 }], products, chains);
    expect(totals.map((t) => [t.chain.id, t.total, t.found])).toEqual([
      ['a', 25, 3],
      ['b', 25, 3],
      ['c', 2, 2],
    ]);
  });
});
