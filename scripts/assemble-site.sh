#!/usr/bin/env bash
# Builds the GitHub Pages folder: the released website + today's prices.
#   scripts/assemble-site.sh <web-dist dir> <prices.tsv.gz> <chain_dates.json> <version> <build> <out dir>
set -euo pipefail
dist="$1"; prices="$2"; dates="$3"; version="$4"; build="$5"; out="$6"

rm -rf "$out"
mkdir -p "$out"
cp -r "$dist"/. "$out"/
rm -rf "$out/data" "$out/version.json"
python data_pipeline/export_web.py "$prices" "$dates" "$out/data" > /dev/null
printf '{"version":"%s","build":"%s"}\n' "$version" "$build" > "$out/version.json"

# Short, clear address for the Android download: <site>/download/
apk="https://github.com/${GITHUB_REPOSITORY:-adibend/barcode-price-compare}/releases/latest/download/sal-chacham.apk"
mkdir -p "$out/download"
cat > "$out/download/index.html" <<HTML
<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="0; url=$apk"><title>הורדת סל חכם לאנדרואיד</title></head>
<body style="font-family:system-ui,sans-serif;padding:24px;line-height:1.5">
<h1>סל חכם לאנדרואיד</h1>
<p>ההורדה מתחילה. אם לא, <a href="$apk">לחצו כאן להורדת הקובץ</a>.</p>
<p>אחרי ההורדה פותחים את הקובץ ומאשרים התקנה. בטלפוני שיאומי ההתקנה עוצרת כמה שניות על "Scanning": זו סריקת האבטחה של הטלפון, לא תקלה באפליקציה.</p>
</body></html>
HTML
touch "$out/.nojekyll"
echo "Site ready in $out (version $version, build $build)"
