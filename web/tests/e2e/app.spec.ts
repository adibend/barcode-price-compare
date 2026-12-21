import { expect, test, type Page } from '@playwright/test';

const pick = (hebrew: string, english: string) => (test.info().project.name === 'hebrew' ? hebrew : english);

async function open(page: Page, hash = '') {
  await page.goto(`./${hash}`);
  // First visit shows the guided tour; finish it.
  const skip = page.getByRole('button', { name: pick('דילוג', 'Skip') });
  if (await skip.isVisible().catch(() => false)) await skip.click();
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `test-results/screens/${test.info().project.name}-${name}.png`, fullPage: true });
}

test('first visit shows a three-step guided tour', async ({ page }) => {
  await page.goto('./');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await shot(page, '00-tour');
  for (let i = 0; i < 2; i++) await dialog.getByRole('button', { name: pick('הבא', 'Next') }).click();
  await dialog.getByRole('button', { name: pick('סיימתי', 'Done') }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('home leads with scanning, in the right language and direction', async ({ page }) => {
  await open(page);
  await expect(page.locator('html')).toHaveAttribute('dir', pick('rtl', 'ltr'));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(pick('כמה זה עולה בכל רשת?', 'What does it cost at each chain?'));
  await expect(page.getByRole('button', { name: pick('סרקו ברקוד', 'Scan a barcode') })).toBeVisible();
  await expect(page.getByText(pick('עוד לא סרקתם כלום', 'Nothing scanned yet'))).toBeVisible();
  await shot(page, '01-home');
});

test('typing a barcode shows its price at every chain, cheapest first', async ({ page, context }) => {
  await context.grantPermissions([]);
  await open(page);
  await page.getByRole('button', { name: pick('סרקו ברקוד', 'Scan a barcode') }).click();
  await expect(page.getByRole('heading', { name: pick('סריקת מוצר', 'Scan a product') })).toBeVisible();
  await shot(page, '02-scan');
  await page.getByPlaceholder(pick('הקלדת ברקוד ידנית', 'Type the barcode')).fill('7290000066325');
  await page.getByRole('button', { name: pick('הצגת מחיר', 'Show price') }).click();
  await expect(page.getByRole('heading', { name: 'במבה אסם 80 גרם' })).toBeVisible();
  const rows = page.getByRole('list', { name: pick('מחיר בכל הרשתות', 'Price at every chain') }).getByRole('listitem');
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toContainText(pick('רמי לוי', 'Rami Levy'));
  await expect(rows.first()).toContainText('₪4.00');
  await expect(rows.first()).toContainText(pick('הכי זול', 'Cheapest'));
  await expect(page.getByText('₪1.20 (30%)')).toBeVisible();
  await expect(page.getByText(pick('המחיר בקופה הוא הקובע', 'The price at the till is what counts'))).toBeVisible();
  // Victory's prices are a day old in the fixture: the app says so.
  await expect(page.getByText(pick('לא עודכן היום', 'not updated today'))).toBeVisible();
  await shot(page, '03-product');
  await page.getByRole('link', { name: pick('חזרה', 'Back') }).click();
  await expect(page.getByRole('link', { name: /במבה אסם 80 גרם/ })).toBeVisible();
});

test('an unknown barcode explains what to do', async ({ page }) => {
  await open(page, '#/product/7290099999999');
  await expect(page.getByRole('heading', { name: pick('המוצר לא נמצא', 'Product not found') })).toBeVisible();
  await expect(page.getByRole('button', { name: pick('סריקת מוצר נוסף', 'Scan another product') })).toBeVisible();
});

test('search by name opens the product', async ({ page }) => {
  await open(page);
  await page.getByRole('searchbox', { name: pick('חיפוש מוצר', 'Search products') }).fill('קוטג');
  await page.getByRole('button', { name: /קוטג' תנובה/ }).click();
  await expect(page.getByRole('heading', { name: /קוטג' תנובה 5%/ })).toBeVisible();
});

test('build a list and compare the basket across chains', async ({ page }) => {
  await open(page, '#/lists');
  await expect(page.getByRole('heading', { name: pick('עוד אין לך רשימה', 'No lists yet') })).toBeVisible();
  await shot(page, '04-lists-empty');
  await page.getByRole('button', { name: pick('בונים רשימה ראשונה', 'Build your first list') }).click();
  const add = page.getByRole('searchbox', { name: pick('הוסיפו מוצר לפי שם', 'Add a product by name') });
  for (const name of ['במבה', 'חלב תנובה', 'ביצים']) {
    await add.fill(name);
    await page.locator('#results').getByRole('button').first().click();
  }
  await page.getByRole('button', { name: new RegExp(`${pick('הוספה', 'Add one')} במבה`) }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'במבה' })).toContainText('2');
  await shot(page, '05-list');
  await page.getByRole('link', { name: pick('השוו את הסל', 'Compare basket') }).click();
  const best = page.getByRole('region', { name: pick('הסל הכי זול', 'Cheapest basket') });
  // 2 Bamba + milk + eggs: Rami Levy 8.00+6.40+12.90 = 27.30
  await expect(best).toContainText(pick('רמי לוי', 'Rami Levy'));
  await expect(best).toContainText('₪27.30');
  await expect(best).toContainText(pick('כל 4 הפריטים נמצאו', 'All 4 items found'));
  await shot(page, '06-compare');

  // Splitting saves only ₪0.20 (milk at Yohananof), less than a ₪10 stop.
  const split = page.getByRole('region', { name: pick('לפצל ולחסוך?', 'Split and save?') });
  await expect(split).toContainText(pick('לא משתלם לפצל', 'Not worth splitting'));
  await split.getByRole('spinbutton').fill('0');
  await split.getByRole('spinbutton').press('Enter');
  await expect(page.getByRole('region', { name: pick('לפצל ולחסוך?', 'Split and save?') })).toContainText('₪0.20');
  await shot(page, '06b-split');
});

test('split the basket by the nearest branches (GPS)', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 32.0853, longitude: 34.7818 }); // central Tel Aviv
  await open(page, '#/lists');
  await page.getByRole('button', { name: pick('בונים רשימה ראשונה', 'Build your first list') }).click();
  const add = page.getByRole('searchbox', { name: pick('הוסיפו מוצר לפי שם', 'Add a product by name') });
  for (const name of ['במבה', 'חלב תנובה']) {
    await add.fill(name);
    await page.locator('#results').getByRole('button').first().click();
  }
  await page.getByRole('link', { name: pick('השוו את הסל', 'Compare basket') }).click();
  const split = page.getByRole('region', { name: pick('לפצל ולחסוך?', 'Split and save?') });
  await split.getByRole('spinbutton').fill('0');
  await split.getByRole('spinbutton').press('Enter');
  await page.getByRole('button', { name: pick('לפי הסניפים הקרובים אליי (GPS)', 'Use branches near me (GPS)') }).click();
  const after = page.getByRole('region', { name: pick('לפצל ולחסוך?', 'Split and save?') });
  await expect(after).toContainText('רמי לוי יד אליהו');
  await expect(after).toContainText(pick('ק״מ', 'km'));
  await expect(after).not.toContainText('שופרסל נתניה');
  await shot(page, '06c-split-gps');
});

test('add to list from a product page', async ({ page }) => {
  await open(page, '#/product/7290000042435');
  await page.getByRole('button', { name: pick('הוספה לרשימה', 'Add to list') }).click();
  await expect(page.getByRole('status').filter({ hasText: pick('נוסף ל', 'Added to') })).toBeVisible();
  await page.getByRole('link', { name: pick('רשימות', 'Lists') }).click();
  await expect(page.getByRole('link', { name: new RegExp(`^${pick('קניות שבועיות', 'Weekly shopping')}`) })).toBeVisible();
});

test('deals tab and account menu', async ({ page }) => {
  await open(page, '#/deals');
  await expect(page.getByRole('heading', { name: pick('מבצעים בדרך', 'Deals are coming') })).toBeVisible();
  await shot(page, '07-deals');
  await page.getByRole('link', { name: pick('תפריט חשבון', 'Account menu') }).click();
  await expect(page.getByText(pick('מצב הרשתות', 'Chain status'))).toBeVisible();
  await expect(page.getByText(/1\.0\.0/)).toBeVisible();
  await shot(page, '08-account');
});

test('switching language keeps working', async ({ page }) => {
  await open(page, '#/account');
  const select = page.getByRole('combobox', { name: pick('שפה', 'Language') });
  await select.selectOption(pick('en', 'he'));
  await expect(page.locator('html')).toHaveAttribute('dir', pick('ltr', 'rtl'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', pick('ltr', 'rtl'));
});

test('dark mode', async ({ page }) => {
  await open(page, '#/account');
  await page.getByRole('combobox', { name: pick('מצב כהה', 'Dark mode') }).selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('link', { name: pick('סריקה', 'Scan') }).click();
  await shot(page, '09-home-dark');
});

test('an update banner appears when a newer version is published', async ({ page }) => {
  await page.route('**/version.json*', (route) => route.fulfill({ json: { version: '9.9.9', build: '1' } }));
  await open(page);
  await expect(page.getByText(pick('יש גרסה חדשה (9.9.9)', 'A new version is available (9.9.9)'))).toBeVisible();
  await page.getByRole('link', { name: pick('רשימות', 'Lists') }).click();
  await expect(page.getByText(/9\.9\.9/)).toBeVisible();
});

test('no horizontal overflow on a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const hash of ['', '#/product/7290000066325', '#/deals', '#/account']) {
    await open(page, hash);
    await page.waitForLoadState('networkidle');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, hash).toBeLessThanOrEqual(0);
  }
});

