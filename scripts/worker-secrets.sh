#!/usr/bin/env bash
# Copies the Worker's secrets from GitHub Secrets (passed as env vars) into
# Cloudflare. Skips any that are not set yet, so the site works without them;
# the matching feature just stays off. Values are never printed.
set -euo pipefail
for name in FIREBASE_SERVICE_ACCOUNT GROQ_API_KEY GEMINI_API_KEY RESEND_API_KEY ADMIN_EMAIL; do
  value="${!name:-}"
  if [ -n "$value" ]; then
    printf '%s' "$value" | npx --yes wrangler@4 secret put "$name" > /dev/null
    echo "Set $name"
  else
    echo "Not set: $name (that feature stays off)"
  fi
done
