#!/usr/bin/env bash
# After a deploy: the site, its price data and its version file must all answer.
#   scripts/check-site.sh <site url> [expected version]
set -euo pipefail
url="${1%/}/"; expected="${2:-}"
for attempt in 1 2 3 4 5 6; do
  if curl -fsS "$url" -o /dev/null && curl -fsS "${url}data/meta.json" -o meta.json && curl -fsS "${url}version.json" -o version.json; then
    break
  fi
  echo "Site not answering yet (attempt $attempt)"; sleep 20
done
curl -fsS "$url" | grep -q 'id="app"' || { echo "::error::Site did not return the app"; exit 1; }
python3 - "$expected" <<'PY'
import json, sys
meta = json.load(open("meta.json")); version = json.load(open("version.json"))
print(f"Site version {version['version']} (build {version['build']}), {meta['products']} products, data from {meta['generated_at']}")
for chain in meta["chains"]:
    print(f"  {chain['id']}: {chain['products']} products, updated {chain['updated']}")
if meta["products"] < 1000:
    sys.exit("::error::Too few products in the published data")
if sys.argv[1] and version["version"] != sys.argv[1]:
    sys.exit(f"::error::Site reports {version['version']}, expected {sys.argv[1]}")
PY
curl -fsSI "${url}download" | grep -qiE "^location: .*sal-chacham.apk" || { echo "::error::/download does not point at the APK"; exit 1; }
curl -fsSI -H "Origin: https://localhost" "${url}data/meta.json" | grep -qi "access-control-allow-origin" || { echo "::error::Data is missing the CORS header the Android app needs"; exit 1; }
health=$(curl -fsS "${url}api/health") || { echo "::error::The Worker API (/api/health) does not answer"; exit 1; }
echo "API: $health"
echo "Site, data, version file and API all answer."
