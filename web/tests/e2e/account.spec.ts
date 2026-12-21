import { expect, test, type Page, type Route } from '@playwright/test';

// These run against a build with FAKE_AUTH=1: sign-in is faked in the page and
// the Worker API (/api/*) is answered here, so no Firebase or Gemini is needed.
const pick = (hebrew: string, english: string) => (test.info().project.name === 'hebrew' ? hebrew : english);

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `test-results/screens/${test.info().project.name}-${name}.png`, fullPage: true });
}

interface Api {
  status?: 'pending' | 'approved' | 'blocked';
  admin?: boolean;
  used?: number;
  calls: { path: string; body: unknown }[];
}

async function mockApi(page: Page, api: Api) {
  await page.route('**/api/**', async (route: Route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api\//, '');
    const body = route.request().postDataJSON() as unknown;
    api.calls.push({ path, body });
    const reply = (json: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(json) });
    if (!(route.request().headers().authorization ?? '').startsWith('Bearer fake:')) return reply({ error: 'sign_in' }, 401);
    if (path === 'me') return reply({ status: api.status ?? 'pending', admin: api.admin ?? false, email: 'dana@example.com', ai: { used: api.used ?? 0, limit: 20, enabled: true } });
    if (path === 'assistant') {
      if ((api.used ?? 0) >= 20) return reply({ error: 'quota' }, 429);
      api.used = (api.used ?? 0) + 1;
      return reply({ reply: pick('הבנתי: 2 במבה וחלב.', 'Got it: 2 Bamba and milk.'), items: [{ query: 'במבה', qty: 2 }, { query: 'חלב תנובה', qty: 1 }, { query: 'קוויאר', qty: 1 }], used: api.used, limit: 20 });
    }
    if (path === 'admin/users') {
      return reply({
        users: [
          { uid: 'u2', email: 'yossi@example.com', name: 'יוסי', status: 'pending', created: '2026-12-21T05:00:00Z', aiToday: 0 },
          { uid: 'u1', email: 'dana@example.com', name: 'Dana', status: 'approved', created: '2026-12-20T05:00:00Z', aiToday: 4 },
        ],
      });
    }
    if (path.startsWith('admin/users/')) return reply({ uid: path.split('/')[2], status: (body as { status: string }).status });
    return reply({ error: 'not_found' }, 404);
  });
}

async function open(page: Page, hash = '') {
  await page.addInitScript(() => localStorage.setItem('sal-chacham:v1', JSON.stringify({ lists: [], recent: [], settings: { lang: null, theme: 'system', tourDone: true } })));
  await page.goto(`./${hash}`);
}

test('sign up, then wait for approval', async ({ page }) => {
  const api: Api = { status: 'pending', calls: [] };
  await mockApi(page, api);
  await open(page);
  await page.getByRole('link', { name: new RegExp(pick('עוזר הקניות', 'Shopping assistant')) }).click();
  await page.getByRole('link', { name: pick('כניסה או הרשמה', 'Sign in or sign up') }).click();
  await expect(page.getByRole('button', { name: pick('המשך עם Google', 'Continue with Google') })).toBeVisible();
  await page.getByRole('link', { name: pick('אין לי חשבון, להרשמה', 'No account yet? Sign up') }).click();
  await page.getByLabel(pick('שם', 'Name'), { exact: true }).fill('Dana');
  await page.getByLabel(pick('אימייל', 'Email')).fill('dana@example.com');
  await page.getByLabel(pick('סיסמה', 'Password'), { exact: false }).fill('secret123');
  await shot(page, '10-signup');
  await page.getByRole('button', { name: pick('הרשמה', 'Sign up'), exact: true }).click();
  await expect(page.getByRole('heading', { name: pick('החשבון ממתין לאישור', 'Your account is waiting for approval') })).toBeVisible();
  await shot(page, '11-pending');
  await page.goto('./#/account');
  await expect(page.getByText(pick('ממתין לאישור', 'Waiting for approval')).first()).toBeVisible();
  await page.getByRole('button', { name: pick('התנתקות', 'Sign out') }).click();
  await expect(page.getByRole('link', { name: pick('כניסה או הרשמה', 'Sign in or sign up') })).toBeVisible();
});

test('approved user asks the assistant and saves the answer as a list', async ({ page }) => {
  const api: Api = { status: 'approved', used: 3, calls: [] };
  await mockApi(page, api);
  await page.addInitScript(() => localStorage.setItem('sal-chacham:fake-user', JSON.stringify({ uid: 'u1', email: 'dana@example.com', name: 'Dana', verified: true })));
  await open(page, '#/assistant');
  await expect(page.getByText(pick('נשארו לך 17 מתוך 20 שאלות היום', '17 of 20 questions left today'))).toBeVisible();
  await page.getByRole('textbox', { name: pick('כתבו רשימה או שאלה', 'Write a list or a question') }).fill('2 במבה וחלב');
  await page.getByRole('button', { name: pick('שליחה', 'Send') }).click();
  await expect(page.getByText(pick('הבנתי: 2 במבה וחלב.', 'Got it: 2 Bamba and milk.'))).toBeVisible();
  // Prices come from our data, not the model: Bamba is cheapest at Rami Levy (₪4.00).
  await expect(page.locator('.ai-item').filter({ hasText: 'במבה' })).toContainText('₪4.00');
  await expect(page.locator('.ai-item').filter({ hasText: 'קוויאר' })).toContainText(pick('לא נמצא אצלנו', 'Not in our data'));
  await expect(page.getByText(pick('כל הסל הכי זול ב', 'The whole basket is cheapest at'))).toBeVisible();
  await expect(page.getByText(pick('נשארו לך 16 מתוך 20', '16 of 20'))).toBeVisible();
  expect(api.calls.find((c) => c.path === 'assistant')?.body).toMatchObject({ message: '2 במבה וחלב' });
  await shot(page, '13-assistant');
  await page.getByRole('button', { name: pick('שמירה כרשימה', 'Save as a list') }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'במבה' })).toContainText('2');
});

test('the assistant says when the daily quota is used up', async ({ page }) => {
  const api: Api = { status: 'approved', used: 20, calls: [] };
  await mockApi(page, api);
  await page.addInitScript(() => localStorage.setItem('sal-chacham:fake-user', JSON.stringify({ uid: 'u1', email: 'dana@example.com', name: 'Dana', verified: true })));
  await open(page, '#/assistant');
  await expect(page.getByText(pick('נשארו לך 0 מתוך 20', '0 of 20'))).toBeVisible();
  await expect(page.getByRole('textbox', { name: pick('כתבו רשימה או שאלה', 'Write a list or a question') })).toBeDisabled();
});

test('admin approves a new user', async ({ page }) => {
  const api: Api = { status: 'approved', admin: true, calls: [] };
  await mockApi(page, api);
  await page.addInitScript(() => localStorage.setItem('sal-chacham:fake-user', JSON.stringify({ uid: 'boss', email: 'boss@example.com', name: 'Boss', verified: true })));
  await open(page, '#/account');
  await page.getByRole('link', { name: pick('ניהול משתמשים', 'Manage users') }).click();
  const pending = page.getByRole('listitem').filter({ hasText: 'yossi@example.com' });
  await expect(pending).toBeVisible();
  await shot(page, '12-admin');
  await pending.getByRole('button', { name: pick('אישור', 'Approve') }).click();
  await expect(page.getByText(pick('המשתמש אושר', 'User approved'))).toBeVisible();
  expect(api.calls.find((c) => c.path === 'admin/users/u2')?.body).toEqual({ status: 'approved' });
  await expect(page.getByText(pick('אין בקשות חדשות.', 'No new requests.'))).toBeVisible();
});
