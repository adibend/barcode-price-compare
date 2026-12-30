import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:4173/',
    trace: 'off',
    screenshot: 'only-on-failure',
    ...devices['Pixel 7'],
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
  },
  projects: [
    { name: 'hebrew', use: { locale: 'he-IL' } },
    { name: 'english', use: { locale: 'en-US' } },
    // iPhone: Safari's engine. CI installs it; locally, add IPHONE=1.
    ...(process.env.CI || process.env.IPHONE ? [{ name: 'hebrew-iphone', use: { ...devices['iPhone 15'], locale: 'he-IL', launchOptions: {} } }] : []),
  ],
  webServer: {
    command: 'npm run preview',
    url: 'http://localhost:4173/',
    reuseExistingServer: !process.env.CI,
  },
});
