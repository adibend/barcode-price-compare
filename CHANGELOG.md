# Changelog

Releases are made by a commit on `main` whose message starts with `Release vX.Y.Z`.
The website and the Android app always ship together with the same version.

## 1.1.0 (2026-12-30)

**Prices**

- **Fresh prices reach the app again.** The daily job was collecting prices from five chains and then failing one step before publishing, so the app stayed on Shufersal's prices from 20.12.2026. A failed warning can no longer stop the update, and a check three times a day now fails when the live prices are old or have fewer than three chains.
- **13 more chains**: Keshet Teamim and Dor Alon among the main ones, and 11 smaller or local chains (Politzer, King Store, Salah Dabbah, Wolt Market and others) shown when you ask for them. Victory, Carrefour and Hazi Hinam don't answer the servers our daily job runs on, so they have no prices for now.
- Prices are collected twice a day, so one failed run is made up for the same day. A chain that fails for 10 days leaves the app.
- When prices are more than two days old, the app says so on every price screen.
- **Price drops** (Deals tab): drops of the last week, your own products first. A drop counts only when the same branches are compared and all of them are cheaper than the cheapest one was before, so the list starts empty and fills over the first days.
- **Always an answer for an unknown barcode**: the product's name (from Open Food Facts), similar products that do have a price, and a place to add the price you saw. Reported prices are marked as not verified.

**Address**

- The website moves to **smart-basket-barcode.adibend.workers.dev**. The first address forwards to it, and phones with version 1.0.0 keep getting prices. Lists saved in a browser on the first address don't move to the new one; lists in the Android app stay.

**Baskets**

- **Split the basket**: checks whether buying at two supermarkets saves more than the cost of the extra stop (₪10 by default; you can change it), and says when no single chain has the whole basket.
- **GPS**: uses the nearest branch of each chain, up to 25 km away. Your location is worked out on the phone and never sent.

**Accounts**

- Sign up with an email (or Google on the website). The admin approves or blocks each new account and gets an email for every sign-up. Scanning and comparing stay open to everyone.
- **Your lists follow your account** to every device: Android, iPhone and computer.
- **AI shopping assistant** for approved accounts: write a list in your own words. The AI only turns it into products; prices always come from our data, and a reply with a made-up price is not shown. 20 questions a day, adjustable per person (5 to 200).
- Optional email when a price drops on a product in your lists.
- Feedback is sent from inside the app; no GitHub account needed.

**Admin**

- Activity log: scans, searches, baskets, sign-ins, errors and feedback, with the outcome. People who aren't signed in appear under an anonymous id, and their history joins their account if they sign in later.
- Each person's app version, last visit and daily AI limit; a report to download.
- A daily report by email, and an email for every pipeline run.

**Small things**

- Typing isn't interrupted when the screen refreshes. Enter opens the first match. A search with no match says what to try.
- Android's back button goes up one screen, and leaves the app only from home.
- Hebrew counts agree with the noun (שני מוצרים, שתי רשתות).
- Fonts ship inside the app, so it looks right offline and nothing is requested from Google when it opens.
- iPhone: instructions for adding the app to the Home Screen.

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
