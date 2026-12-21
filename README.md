# סל חכם (Smart Basket)

Scan a supermarket product's barcode and see what it costs at every big Israeli
chain: Shufersal, Rami Levy, Yohananof, Victory, Osher Ad, Tiv Taam (Hazi Hinam
and Carrefour when their sites answer). Build a shopping list and see which
chain has the whole basket cheapest.

- **Website:** `https://sal-chacham.<account>.workers.dev/` (a Cloudflare
  Worker serving static files; each release run prints the exact address)
- **Android:** `<website>/download`, or `sal-chacham.apk` from the latest
  release. It installs over the earlier Price Check app.

## How it works

| Part | Where | What |
|---|---|---|
| Prices | `data_pipeline/` | Israel's price-transparency law makes chains publish full price files daily. A morning GitHub Actions job (`prices-daily.yml`) downloads them with [il-supermarket-scraper](https://github.com/OpenIsraeliSupermarkets/israeli-supermarket-scarpers), retries each chain, keeps yesterday's prices for a chain that fails, and opens an issue when a pilot chain goes stale. `export_web.py` turns the result into small JSON files. |
| App | `web/` | One TypeScript code base (Vite). The website is the PWA, served by a Cloudflare Worker (static assets, `wrangler.jsonc`); the Android app is the same build wrapped with Capacitor. The phone never downloads from the chains: it reads the published JSON. |
| Scanning | `web/src/scanner.ts` | Android: Google's code scanner (no camera permission). Website: the camera with BarcodeDetector, or a WebAssembly reader on browsers without it (iPhone). |

Everything the user saves (lists, recent scans, settings) stays on the device in
this version.

## Develop and test

```
cd web
npm ci
npm run fixture-data      # small test prices into public/data
npm run dev               # http://localhost:5173
npm run lint && npm test  # ESLint + unit tests (Vitest)
npm run build && npx playwright test   # browser tests, Hebrew + English
npm run build:android && (cd android && ./gradlew assembleDebug)   # APK

cd ../data_pipeline && python -m unittest discover -s tests
```

## CI and releases

- `ci.yml` runs on every push and pull request: pipeline tests, lint, unit
  tests, build, Playwright (every flow, both languages, screenshots), APK build
  and an Android emulator run that opens every screen and saves screenshots.
- `release.yml`: a commit on `main` that starts with `Release vX.Y.Z` (matching
  `web/package.json` and a `## X.Y.Z` section in `CHANGELOG.md`) runs all tests,
  then publishes the APK and the website together and checks that the site,
  its data and its version file answer. No tags to push by hand.
- `prices-daily.yml` refreshes the prices on the site every morning; the site's
  code changes only with a release.
- Secrets live only in GitHub Secrets, never in the code (the repo is public):
  - `CLOUDFLARE_API_TOKEN`: a Cloudflare API token with **Account → Workers Scripts → Edit**.
  - `CLOUDFLARE_ACCOUNT_ID`: the account id (Cloudflare dashboard, right side of the account home).
  - Optional, for accounts and the AI assistant (each feature stays off until its secret is set):
    - `FIREBASE_WEB_CONFIG`: the web app config from Firebase (Project settings → Your apps → Web), as JSON.
    - `FIREBASE_SERVICE_ACCOUNT`: a service account key (Project settings → Service accounts → Generate new private key), the whole JSON.
    - `GEMINI_API_KEY`: from Google AI Studio.
    - `RESEND_API_KEY`: from resend.com, used for the admin's sign-up emails.
    - `ADMIN_EMAIL`: the admin's email. That account is approved automatically and sees the admin screen.
