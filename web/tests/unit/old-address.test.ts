// @vitest-environment node
import { expect, it } from 'vitest';
import old from '../../worker/old-address';

it('the old address forwards people and still serves prices to v1.0.0 phones', async () => {
  const asked: string[] = [];
  const env = { NEW_NAME: 'smart-basket-barcode', MAIN: { fetch: async (r: Request) => (asked.push(r.url), new Response('{}')) } };
  const get = (path: string) => old.fetch(new Request(`https://sal-chacham.x.workers.dev${path}`), env);
  expect((await get('/data/p/25.json')).status).toBe(200);
  expect((await get('/version.json?t=1')).status).toBe(200);
  expect(asked).toEqual(['https://smart-basket-barcode.x.workers.dev/data/p/25.json', 'https://smart-basket-barcode.x.workers.dev/version.json?t=1']);
  const page = await get('/download');
  expect([page.status, page.headers.get('location')]).toEqual([302, 'https://smart-basket-barcode.x.workers.dev/download']);
});
