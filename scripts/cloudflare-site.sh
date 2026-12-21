#!/usr/bin/env bash
# Makes sure the Cloudflare Pages project exists and prints the site's address
# (https://<subdomain>/). Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.
set -euo pipefail
project="${1:-sal-chacham}"
: "${CLOUDFLARE_API_TOKEN:?Add the CLOUDFLARE_API_TOKEN secret (see README)}"
: "${CLOUDFLARE_ACCOUNT_ID:?Add the CLOUDFLARE_ACCOUNT_ID secret (see README)}"
api="https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/pages/projects"
auth=(-H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" -H "Content-Type: application/json")
if ! curl -fsS "${auth[@]}" "$api/$project" -o project.json; then
  curl -fsS "${auth[@]}" -X POST "$api" -d "{\"name\":\"$project\",\"production_branch\":\"main\"}" -o project.json \
    || { echo "::error::Could not create the Cloudflare Pages project. Check the token has 'Cloudflare Pages: Edit'." >&2; exit 1; }
fi
python3 -c 'import json; print("https://" + json.load(open("project.json"))["result"]["subdomain"] + "/")'
