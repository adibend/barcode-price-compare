#!/usr/bin/env bash
# Builds the folder the Cloudflare Worker serves: the released website + today's prices.
#   scripts/assemble-site.sh <web-dist dir> <prices.tsv.gz> <chain_dates.json> <version> <build> <out dir>
set -euo pipefail
dist="$1"; prices="$2"; dates="$3"; version="$4"; build="$5"; out="$6"

rm -rf "$out"
mkdir -p "$out"
cp -r "$dist"/. "$out"/
rm -rf "$out/data" "$out/version.json"
python data_pipeline/export_web.py "$prices" "$dates" "$out/data" > /dev/null
# Branch locations and price drops, when the daily job has made them.
for extra in stores.json drops.json; do
  if [ -f "$(dirname "$prices")/$extra" ]; then cp "$(dirname "$prices")/$extra" "$out/data/$extra"; fi
done
printf '{"version":"%s","build":"%s"}\n' "$version" "$build" > "$out/version.json"

# Short, clear address for the Android download: <site>/download
apk="https://github.com/${GITHUB_REPOSITORY:-adibend/barcode-price-compare}/releases/latest/download/sal-chacham.apk"
printf '/download %s 302\n/download/ %s 302\n' "$apk" "$apk" > "$out/_redirects"

# The Android app loads data from this site, so the data must allow other origins.
cat > "$out/_headers" <<'HEADERS'
/data/*
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=1800
/version.json
  Access-Control-Allow-Origin: *
  Cache-Control: no-cache
/index.html
  Cache-Control: no-cache
HEADERS
echo "Site ready in $out (version $version, build $build)"
