#!/usr/bin/env bash
# Run only against a fresh, private PostgreSQL socket. Never use a project .env.
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$(mktemp -d /tmp/urlsy-test.XXXXXXXX)
trap 'pg_ctl -D "$work/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$work"' EXIT
initdb -U urlsy_test -D "$work/data" -A trust --no-locale -E UTF8 >/dev/null
pg_ctl -D "$work/data" -l "$work/log" -o "-h '' -k $work" -w start || { cat "$work/log"; exit 1; }
export DATABASE_URL="postgresql://urlsy_test@localhost/postgres?host=$work"
export DIRECT_URL="$DATABASE_URL"
for sql in prisma/migrations/*/migration.sql; do
  psql -X -v ON_ERROR_STOP=1 -h "$work" -U urlsy_test -d postgres -f "$sql" >/dev/null
done
export URLSY_MCP_RESOURCE=https://mcp.urlsy.test/mcp
export URLSY_MCP_EXCHANGE_SECRET=test-only-mcp-exchange-01234567890123456789
export APP_BASE_URL=https://urlsy.test
export AUTH_SECRET=test-only-auth-secret-01234567890123456789
export URLSY_CHATGPT_CLIENT_ID=test-client
export URLSY_CHATGPT_CLIENT_SECRET=test-only-123456789012345678901234567890
export URLSY_CHATGPT_ENABLED=true
export MOBILE_JWT_SECRET=test-only-mobile-secret-01234567890123456789
if [[ "${1:-}" == "--browser" ]]; then
  export work
  bash tests/integration/browser.sh
  exit
fi
TSX_TSCONFIG_PATH=tests/integration/tsconfig.json node --import tsx --test tests/integration/*.test.ts
