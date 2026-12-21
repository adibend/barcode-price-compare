import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

// The site lives at https://adibend.github.io/barcode-price-compare/.
// The Android app is a local copy of the same build, so it reads prices from the site.
const SITE = 'https://adibend.github.io/barcode-price-compare/';

export default defineConfig(({ mode }) => ({
  base: mode === 'android' ? './' : (process.env.BASE_PATH ?? './'),
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD__: JSON.stringify(process.env.BUILD_NUMBER ?? 'dev'),
    __SITE__: JSON.stringify(SITE),
    __REMOTE_DATA__: JSON.stringify(mode === 'android'),
  },
  build: { outDir: 'dist', target: 'es2022' },
  test: { environment: 'jsdom', include: ['tests/unit/**/*.test.ts'] },
}));
