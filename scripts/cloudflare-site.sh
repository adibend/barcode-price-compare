#!/usr/bin/env bash
# Prints the website's address, https://<Worker name in wrangler.jsonc>.<your workers.dev subdomain>/
# Needs CLOUDFLARE_API_TOKEN (Account > Workers Scripts > Edit) and CLOUDFLARE_ACCOUNT_ID.
set -euo pipefail
worker="${1:-$(sed -nE 's/^ *"name": "([^"]+)".*/\1/p' wrangler.jsonc | head -1)}"
: "${CLOUDFLARE_API_TOKEN:?Add the CLOUDFLARE_API_TOKEN secret (see README)}"
: "${CLOUDFLARE_ACCOUNT_ID:?Add the CLOUDFLARE_ACCOUNT_ID secret (see README)}"
curl -fsS -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
  "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/workers/subdomain" -o subdomain.json \
  || { echo "::error::Cloudflare refused the token. It needs Account > Workers Scripts > Edit." >&2; exit 1; }
sub=$(python3 -c 'import json; print(json.load(open("subdomain.json"))["result"]["subdomain"] or "")')
[ -n "$sub" ] || { echo "::error::This Cloudflare account has no workers.dev subdomain yet. Open Workers & Pages once in the dashboard to pick one." >&2; exit 1; }
echo "https://$worker.$sub.workers.dev/"
