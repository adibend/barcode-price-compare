#!/usr/bin/env bash
# This app deploys its own database rules, which close the database to direct access. On Trip Flights'
# Firebase project that would lock every Trip Flights user out, so a shared project is refused.
set -euo pipefail
[ -n "${FIREBASE_SERVICE_ACCOUNT:-}" ] || { echo "No FIREBASE_SERVICE_ACCOUNT: accounts stay off."; exit 0; }
project=$(printf '%s' "$FIREBASE_SERVICE_ACCOUNT" | python3 -c 'import json,sys; print(json.load(sys.stdin)["project_id"])' 2>/dev/null) \
  || { echo "::error::FIREBASE_SERVICE_ACCOUNT is not a service account JSON file"; exit 1; }
if [ "$project" = "trip-flights" ]; then
  echo "::error::FIREBASE_SERVICE_ACCOUNT belongs to the Trip Flights project. Create a separate Firebase project for this app: releasing with this key would replace Trip Flights' database rules."
  exit 1
fi
if [ -n "${FIREBASE_WEB_CONFIG:-}" ]; then
  web=$(printf '%s' "$FIREBASE_WEB_CONFIG" | python3 -c 'import json,sys; print(json.load(sys.stdin)["projectId"])' 2>/dev/null) \
    || { echo "::error::FIREBASE_WEB_CONFIG must be JSON, with quotes around the names"; exit 1; }
  [ "$web" = "$project" ] || { echo "::error::FIREBASE_WEB_CONFIG and FIREBASE_SERVICE_ACCOUNT are from different Firebase projects"; exit 1; }
fi
echo "Firebase project: this app's own"
