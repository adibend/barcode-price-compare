/** Help for a barcode the chains' files don't have: its name (Open Food Facts) and similar products. */
import type { PriceData } from './data';

export interface KnownName {
  name: string;
  brand: string;
}

export async function openFoodFacts(barcode: string, fetcher: typeof fetch = (...a) => fetch(...a), timeout = 4000): Promise<KnownName | null> {
  try {
    const response = await fetcher(`https://world.openfoodfacts.org/api/v2/product/${barcode.padStart(barcode.length > 8 ? 13 : 8, '0')}.json?fields=product_name,product_name_he,brands`, { signal: AbortSignal.timeout(timeout) });
    if (!response.ok) return null;
    const { product } = (await response.json()) as { product?: { product_name?: string; product_name_he?: string; brands?: string } };
    const name = (product?.product_name_he || product?.product_name || '').trim();
    return name ? { name: name.slice(0, 120), brand: (product?.brands ?? '').split(',')[0].trim().slice(0, 60) } : null;
  } catch {
    return null;
  }
}

/** Products whose name shares the first words: all of them if possible, otherwise fewer. */
export async function similar(data: Pick<PriceData, 'search'>, name: string, max = 5): Promise<[string, string][]> {
  const words = name.replace(/[^\p{L}\p{N}%'"\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 1 && !/^\d/.test(w));
  for (let n = Math.min(3, words.length); n > 0; n--) {
    const hits = await data.search(words.slice(0, n).join(' '), max).catch(() => []);
    if (hits.length) return hits;
  }
  return [];
}
