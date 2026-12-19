#!/usr/bin/env bash
# Run from the isolated cluster in run.sh. Don't load URLsy's normal .env files.
set -euo pipefail
: "${work:?Run bash tests/integration/run.sh --browser}"
[[ "$work" == /tmp/urlsy-test.* && "$DATABASE_URL" == "postgresql://urlsy_test@localhost/postgres?host=$work" ]]
export NEXT_TELEMETRY_DISABLED=1
export NODE_ENV=production
export AUTH_SECRET="$(openssl rand -hex 32)"
export URLSY_CHATGPT_CLIENT_SECRET="$(openssl rand -hex 32)"
unset URLSY_MCP_RESOURCE URLSY_MCP_EXCHANGE_SECRET
export URLSY_CHATGPT_CREATE_ENABLED="${URLSY_TEST_CREATE:-true}"
export URLSY_CHATGPT_GUEST_ENABLED="${URLSY_TEST_GUEST:-false}"
export GOOGLE_CLIENT_ID=local-test GOOGLE_CLIENT_SECRET=local-test
unset NEXT_PUBLIC_POSTHOG_KEY NEXT_PUBLIC_POSTHOG_HOST POSTHOG_API_KEY
if [[ "$URLSY_CHATGPT_GUEST_ENABLED" == "true" ]]; then
  # The browser intercepts these requests. A guest review must never send one.
  export NEXT_PUBLIC_POSTHOG_KEY=local-test-key
fi
mkdir "$work/web"
cp -R app lib prisma types tsconfig.json package.json package-lock.json next.config.ts postcss.config.mjs auth.ts instrumentation-client.ts proxy.ts "$work/web/"
ln -s "$PWD/node_modules" "$work/web/node_modules"
(cd "$work/web" && ./node_modules/.bin/next build --webpack) >"$work/build.log" 2>&1 || { tail -30 "$work/build.log"; exit 1; }
openssl req -x509 -nodes -newkey rsa:2048 -days 1 -subj '/CN=localhost' \
  -addext "subjectAltName=IP:127.0.0.1" -keyout "$work/key.pem" -out "$work/cert.pem" 2>/dev/null
export NODE_EXTRA_CA_CERTS="$work/cert.pem"
node tests/integration/browser.mjs "$work"
