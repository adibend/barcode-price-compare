# סל חכם (Smart Basket)

Scan a supermarket product's barcode and see what it costs at every big Israeli
chain: Shufersal, Rami Levy, Yohananof, Osher Ad, Tiv Taam, Keshet Teamim, Dor Alon and 11
smaller chains (Victory, Hazi Hinam and Carrefour when their sites answer). Build a shopping list and see which
chain has the whole basket cheapest.

- **Website:** `https://smart-basket-barcode.<account>.workers.dev/` (a Cloudflare
  Worker serving static files; each release run prints the exact address)
- **Android:** `<website>/download`, or `sal-chacham.apk` from the latest
  release. It installs over the earlier Price Check app.

## How it works

| Part | Where | What |
|---|---|---|
| Prices | `data_pipeline/` | Israel's price-transparency law makes chains publish full price files daily. A morning GitHub Actions job (`prices-daily.yml`) downloads them with [il-supermarket-scraper](https://github.com/OpenIsraeliSupermarkets/israeli-supermarket-scarpers), retries each chain, keeps yesterday's prices for a chain that fails, and opens an issue when a pilot chain goes stale. `export_web.py` turns the result into small JSON files. |
| App | `web/` | One TypeScript code base (Vite). The website is the PWA, served by a Cloudflare Worker (static assets, `wrangler.jsonc`); the Android app is the same build wrapped with Capacitor. The phone never downloads from the chains: it reads the published JSON. |
| Scanning | `web/src/scanner.ts` | Android: Google's code scanner (no camera permission). Website: the camera with BarcodeDetector, or a WebAssembly reader on browsers without it (iPhone). |
| Server | `web/worker/` | The Worker's `/api`: accounts with admin approval, AI assistant, activity log, feedback, list sync, reported prices. It is the only thing that touches the database. |
| Daily jobs | `web/jobs/`, `data_pipeline/drops.py` | Price drops, the admin's daily report, and emails to users (a rehearsal to the admin until approved). |

Without an account, everything the user saves stays on the device; with one, their
lists follow it. Setup of keys and accounts: [docs/setup.md](docs/setup.md). For users:
[guide](docs/user-guide.md), [מדריך בעברית](docs/user-guide.he.md).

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
- `daily-mail.yml`: after the prices, the admin's report and the (rehearsal) emails for users.
- `probe.yml`: three times a day, is the live site up, fresh, and with enough chains.
- `notify.yml`: an email for every finished run, passed or failed.
- Secrets live only in GitHub Secrets, never in the code (the repo is public). The list, and where
  to get each: [docs/setup.md](docs/setup.md). Each feature stays off until its secret is set.
