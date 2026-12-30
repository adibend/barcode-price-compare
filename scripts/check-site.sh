#!/usr/bin/env bash
# After a deploy: the site, its price data and its version file must all answer.
#   scripts/check-site.sh <site url> [expected version]
# MAX_AGE_HOURS and MIN_CHAINS, when set, also fail on old prices or too few chains to compare.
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
import datetime as dt, json, os, sys
meta = json.load(open("meta.json")); version = json.load(open("version.json"))
print(f"Site version {version['version']} (build {version['build']}), {meta['products']} products, data from {meta['generated_at']}")
for chain in meta["chains"]:
    print(f"  {chain['id']}: {chain['products']} products, updated {chain['updated']}")
if meta["products"] < 1000:
    sys.exit("::error::Too few products in the published data")
if os.environ.get("MIN_CHAINS") and len(meta["chains"]) < int(os.environ["MIN_CHAINS"]):
    sys.exit(f"::error::Only {len(meta['chains'])} chain(s) on the site: nothing to compare")
age = (dt.datetime.now(dt.timezone.utc) - dt.datetime.fromisoformat(meta["generated_at"])).total_seconds() / 3600
if os.environ.get("MAX_AGE_HOURS") and age > int(os.environ["MAX_AGE_HOURS"]):
    sys.exit(f"::error::Prices on the site are {age:.0f} hours old")
if sys.argv[1] and version["version"] != sys.argv[1]:
    sys.exit(f"::error::Site reports {version['version']}, expected {sys.argv[1]}")
PY
curl -fsSI "${url}download" | grep -qiE "^location: .*sal-chacham.apk" || { echo "::error::/download does not point at the APK"; exit 1; }
curl -fsSI -H "Origin: https://localhost" "${url}data/meta.json" | grep -qi "access-control-allow-origin" || { echo "::error::Data is missing the CORS header the Android app needs"; exit 1; }
if health=$(curl -fsS "${url}api/health"); then echo "API: $health"
elif [ -n "$expected" ]; then echo "::error::The Worker API (/api/health) does not answer"; exit 1
else echo "::warning::No Worker API on the live version (it comes with 1.1.0)"; fi
echo "Site, data and version file all answer."
