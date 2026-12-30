import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { firebaseConfig } from './scripts/firebase-config.mjs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

// The site is a Cloudflare Worker serving static files (see wrangler.jsonc).
// The Android app is a local copy of the same build, so it reads prices from the site.
const SITE = (process.env.SITE_URL ?? 'http://localhost:4173/').replace(/\/?$/, '/');

export default defineConfig(({ mode }) => ({
  base: mode === 'android' ? './' : (process.env.BASE_PATH ?? './'),
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD__: JSON.stringify(process.env.BUILD_NUMBER ?? 'dev'),
    __SITE__: JSON.stringify(SITE),
    __REMOTE_DATA__: JSON.stringify(mode === 'android'),
    // Firebase web config (public by design; set from GitHub Secrets at build time).
    __FIREBASE__: JSON.stringify(firebaseConfig(process.env.FIREBASE_WEB_CONFIG)),
    // Browser tests only: a fake signed-in user instead of Firebase.
    __FAKE_AUTH__: JSON.stringify(process.env.FAKE_AUTH === '1' && mode !== 'android'),
  },
  build: { outDir: 'dist', target: 'es2022' },
  test: { environment: 'jsdom', include: ['tests/unit/**/*.test.ts'] },
}));
