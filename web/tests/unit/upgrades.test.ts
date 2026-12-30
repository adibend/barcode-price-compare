import { describe, expect, it } from 'vitest';
import { ageHours } from '../../src/data';
import { enAgree, heAgree } from '../../src/he-count';
import { setLang, t } from '../../src/i18n';
import { mergeLists, parseLists, type SyncedList } from '../../src/sync';
import { openFoodFacts, similar } from '../../src/unknown';
import { Store } from '../../src/store';
import { adminReport, dropMails, rescueMails, type Line, type Person } from '../../jobs/daily';

describe('Hebrew counts', () => {
  it('agree with the noun', () => {
    expect(heAgree('2 מוצרים')).toBe('שני מוצרים');
    expect(heAgree('2 חבילות, 1 פריטים')).toBe('שתי חבילות, פריט אחד');
    expect(heAgree('שני חבילות ושלוש בקבוקים')).toBe('שתי חבילות ושלושה בקבוקים');
    expect(heAgree('12 מוצרים ביום שני')).toBe('12 מוצרים ביום שני');
  });
  it('apply to app strings', () => {
    setLang('he');
    expect(t('basketSummary', { list: 'שבת', n: 2, c: 2 })).toBe('שבת · שני פריטים · שתי רשתות');
    setLang('en');
    expect(t('basketSummary', { list: 'Sat', n: 1, c: 5 })).toBe('Sat · 1 item · 5 chains');
    expect(enAgree('11 items, 0.1 items')).toBe('11 items, 0.1 items');
  });
});

describe('list sync', () => {
  const list = (id: string, updated: string, name = id): SyncedList => ({ id, name, items: [{ barcode: '7290000066325', name: 'במבה', qty: 1 }], updated });
  const now = Date.parse('2026-12-30T00:00:00Z');
  it('the newest change of each list wins', () => {
    const out = mergeLists([list('a', '2026-12-29', 'old'), list('b', '2026-12-29')], [list('a', '2026-12-30', 'new'), list('c', '2026-12-28')], now);
    expect(out.map((l) => ('name' in l ? l.name : ''))).toEqual(['new', 'b', 'c']);
  });
  it('a deleted list does not come back from another device, unless it was changed later', () => {
    const gone: SyncedList = { id: 'a', updated: '2026-12-29', deleted: true };
    expect(mergeLists([gone], [list('a', '2026-12-28')], now)).toEqual([gone]);
    expect(mergeLists([gone], [list('a', '2026-12-30')], now)).toEqual([list('a', '2026-12-30')]);
  });
  it('ignores malformed or unsafe data', () => {
    expect(parseLists('oops')).toEqual([]);
    expect(parseLists(JSON.stringify([list('ok', '1'), { id: '"><img>', name: 'x', items: [], updated: '1' }, { id: 'b', name: 'x', updated: '1', items: [{ barcode: '"x', name: 'y', qty: 1 }] }]))).toHaveLength(1);
  });
  it('the store remembers deletions and loads data saved by 1.0', () => {
    localStorage.setItem('sal-chacham:v1', JSON.stringify({ lists: [{ id: 'a', name: 'שבת', items: [], updated: '2026-12-01' }], recent: [], settings: { lang: 'he', theme: 'dark', tourDone: true } }));
    const store = new Store();
    let changes = 0;
    store.onListsChange = () => changes++;
    store.deleteList('a');
    expect(store.lists).toEqual([]);
    expect(store.synced).toMatchObject([{ id: 'a', deleted: true }]);
    expect(changes).toBe(1);
    expect(store.settings.theme).toBe('dark');
  });
});

describe('unknown barcode', () => {
  it('takes the Hebrew name when there is one, and survives a dead service', async () => {
    const reply = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    expect(await openFoodFacts('7290000000017', reply({ product: { product_name: 'Milk', product_name_he: 'חלב', brands: 'תנובה, x' } }))).toEqual({ name: 'חלב', brand: 'תנובה' });
    expect(await openFoodFacts('7290000000017', reply({}, 404))).toBeNull();
    expect(await openFoodFacts('7290000000017', (async () => Promise.reject(new Error('down'))) as unknown as typeof fetch)).toBeNull();
  });
  it('looks for similar products with fewer and fewer words', async () => {
    const asked: string[] = [];
    const search = async (q: string): Promise<[string, string][]> => {
      asked.push(q);
      return q === 'חלב' ? [['1', 'חלב 3%']] : [];
    };
    expect(await similar({ search }, 'חלב עיזים טרי 1 ליטר')).toEqual([['1', 'חלב 3%']]);
    expect(asked).toEqual(['חלב עיזים טרי', 'חלב עיזים', 'חלב']);
  });
});

describe('daily emails', () => {
  const now = new Date('2026-12-30T08:00:00Z');
  const person = (p: Partial<Person>): Person => ({ id: 'u1', email: 'dana@example.com', name: 'Dana', status: 'approved', alerts: true, anonUids: '', ...p });
  const line = (l: Partial<Line>): Line => ({ time: '2026-12-30T07:00:00Z', uid: 'u1', email: 'dana@example.com', app: '1.1.0', kind: 'scan', message: '', ...l });
  const lists = new Map([['u1', JSON.stringify([{ id: 'a', name: 'x', updated: '1', items: [{ barcode: '7290000066325', name: 'במבה', qty: 1 }] }])]]);
  const chains = new Map([['rami_levy', 'רמי לוי']]);
  const drop = (day: string): [string, string, string, number, number, string] => ['7290000066325', 'במבה <x>', 'rami_levy', 5.5, 4, day];

  it('price drops go only to people who asked, once a day, for their own products', () => {
    const run = (p: Partial<Person>, logs: Line[] = [], day = '2026-12-30T05:00:00Z') => dropMails([person(p)], lists, [drop(day)], chains, logs, now, 'https://site/');
    const [mail] = run({});
    expect(mail.to).toBe('dana@example.com');
    expect(mail.html).toContain('₪4.00');
    expect(mail.html).not.toContain('<x>');
    expect(run({ alerts: false })).toEqual([]);
    expect(run({ status: 'pending' })).toEqual([]);
    expect(run({ id: 'u2' })).toEqual([]);
    expect(run({}, [line({ kind: 'alert', message: mail.mark })])).toEqual([]);
    expect(run({}, [], '2026-12-27T05:00:00Z')).toEqual([]);
  });

  it('a missed barcode that now has a price is reported once, also from before signing in', () => {
    const priced = new Map([['7290000000017', 'חלב']]);
    const miss = line({ uid: 'anon1', email: 'anonymous', message: '7290000000017: not found' });
    const [mail] = rescueMails([person({ anonUids: 'anon1' })], [miss, miss], priced, 'https://site/');
    expect(mail).toMatchObject({ to: 'dana@example.com', mark: 'rescued 7290000000017' });
    expect(rescueMails([person({ anonUids: 'anon1' })], [miss, line({ kind: 'alert', message: mail.mark })], priced, 's')).toEqual([]);
    expect(rescueMails([person({})], [miss], priced, 's')).toEqual([]); // still anonymous: nobody to write to
    expect(rescueMails([person({ anonUids: 'anon1' })], [miss], new Map(), 's')).toEqual([]);
  });

  it('the report counts the last day and escapes what people typed', () => {
    const { counts, html } = adminReport([person({}), person({ id: 'u2', status: 'pending' })], [line({ message: '7290000000017: not found' }), line({ kind: 'feedback', message: '<script>' }), line({ time: '2026-12-01T00:00:00Z' })], '2026-12-29T08:00:00Z');
    expect(counts).toEqual({ scan: 1, feedback: 1, noAnswer: 1, waiting: 1 });
    expect(html).not.toContain('<script>');
  });

  it('knows how old the prices are', () => {
    expect(ageHours({ generated_at: '2026-12-28T08:00:00+00:00', products: 1, chains: [] }, now.getTime())).toBe(48);
  });
});
