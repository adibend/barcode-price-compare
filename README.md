# Price Check: barcode price comparison for Israeli supermarkets

Scan a product's barcode in the store and see what it costs at other big
Israeli chains (Shufersal, Rami Levy, Yohananof, Osher Ad, Tiv Taam and
Victory; Hazi Hinam and Carrefour when their sites answer). The app keeps a
history of what you looked up and works in Hebrew or English.

## Where the prices come from

Israel's Food Law (price transparency, 2015) requires chains to publish their
full price lists every day. A daily GitHub Actions job downloads those files
for a sample of stores per chain with
[il-supermarket-scraper](https://github.com/OpenIsraeliSupermarkets/israeli-supermarket-scarpers),
and `data_pipeline/price_index.py` turns them into one small file,
`prices.tsv.gz`: for every barcode, the lowest and highest price seen at each
chain. The file ships inside the APK and is published on the `latest`
release, where the app's **Refresh** button fetches it (public repo only).

Victory publishes on laibcatalog.co.il, which only answers from Israel, so
GitHub's servers can't reach it. The app downloads Victory's latest PriceFull
files on the phone itself when you tap **Refresh** (`data/victory`).

## Install on your phone

1. On your phone, open this repo's **Releases → latest** and download
   `price-check.apk`.
2. Open the downloaded file. If Android asks, allow your browser to
   "install unknown apps".
3. Tap **Install**. New builds install over the old one.

## Build and test

```
./gradlew assembleDebug testDebug lintDebug       # APK + unit tests + lint
./gradlew connectedDebugAndroidTest               # UI tests (emulator/phone)
cd data_pipeline && python -m unittest discover -s tests
```

CI (`.github/workflows/build.yml`) runs all of this on every push, refreshes
prices daily at 07:00 Israel time, and publishes the APK to the `latest`
release.

## Structure

Started from Google's
[architecture-templates](https://github.com/android/architecture-templates)
(Kotlin, Jetpack Compose, Hilt, MVVM).

- `app/.../data`: price file parser and repository (download + cache)
- `app/.../ui/compare`: the scan and compare screen
- `data_pipeline`: the daily price-list builder

Barcode scanning uses Google's code scanner from Play services, so the app
needs no camera permission.

`app/debug.keystore` is a throwaway debug key with Android's standard
passwords. It only exists so each CI build installs as an update.
