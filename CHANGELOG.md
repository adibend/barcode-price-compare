# Changelog

Releases are made by a commit on `main` whose message starts with `Release vX.Y.Z`.
The website and the Android app always ship together with the same version.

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
