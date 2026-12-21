# Changelog

Releases are made by a commit on `main` whose message starts with `Release vX.Y.Z`.
The website and the Android app always ship together with the same version.

## 1.1.0 (unreleased)

- **Split the basket**: the compare screen checks whether buying at two supermarkets saves more than the cost of the extra stop (₪10 by default; you can change it). It also says when no single chain has the whole basket.
- **GPS**: uses the nearest branch of each chain, up to 25 km away. Your location is worked out on the phone and never sent. Branch addresses come from the chains' Stores files, and the daily job places them on the map with OpenStreetMap.
- **Accounts**: sign up with an email (or Google on the website). The admin approves or blocks each new account and gets an email for every sign-up. Scanning and comparing stay open to everyone.
- **AI shopping assistant**, for approved accounts: write a list in your own words. The AI only turns it into products; the prices, the cheapest basket and the split come from our own data. 20 questions a day per user, counted on the server.
- Admin screen: waiting accounts, approve or block, AI questions today.
- Server: the Cloudflare Worker now also answers `/api/*`. Its keys are Worker secrets, copied from GitHub Secrets at release.
- Tests: Worker API (token checks, approval, admin, quota), Firestore rules in the Firebase emulator, Playwright for sign-up, waiting for approval, the assistant, quota, admin, split and GPS, in Hebrew and English.

## 1.0.0 (2026-12-21)

**סל חכם** replaces the Price Check app (same Android app id and signing key, so it installs over it).

- Scan a barcode and see the product's price at every chain, cheapest first, with the difference between chains. Google's code scanner on Android, the camera in the browser on the website, or type the barcode.
- Search products by name.
- Recently scanned products on the home screen.
- Shopping lists saved on the device, and a basket comparison: which chain has the whole list cheapest.
- Each price shows its date; a chain whose prices could not be refreshed today says so. "The price at the till is what counts."
- Hebrew (right to left) and English, light and dark mode, a short guided tour on first use, feedback link, version and build in the account menu.
- Update banner on every screen when a newer version is out; checked on every open and every return to the app.
- One TypeScript code base (Vite) for the website (a Cloudflare Worker with static files) and the Android app (Capacitor).
- Daily prices: each chain retried up to 3 times; when a chain still fails, yesterday's prices are kept and an issue is opened. Victory is tried every day (its site usually blocks servers outside Israel).
- CI on every push: data pipeline tests, lint, unit tests, Playwright browser tests in Hebrew and English with screenshots, APK build, and an Android emulator run with screenshots of each screen.

Not in this version yet: accounts and user approval, admin page, family sharing, deals and price-drop alerts, e-mail feedback (these need Firebase and Resend).
