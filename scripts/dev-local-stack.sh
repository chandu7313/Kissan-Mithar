#!/usr/bin/env bash
# =============================================================================
# Kissan Mithar — run all Node microservices against a LOCAL PostgreSQL.
#
#   LOCAL_DATABASE_URL=postgresql://postgres@127.0.0.1:5432/kissan_local \
#     ./scripts/dev-local-stack.sh
#
# Safety: refuses to start unless the database host is localhost / 127.0.0.1,
# and overrides DATABASE_URL / DIRECT_URL / secrets for every service so a
# service-level .env (which may point at a shared/remote database) is ignored.
# Ports (LOCAL_PORT_BASE, default 4000): gateway +0, media +10, notification +11,
#   field +12, marketplace +13, ai +14, identity +15, analytics +16.
#   Use e.g. LOCAL_PORT_BASE=4100 when the regular `npm run dev` stack is running.
# =============================================================================
set -euo pipefail

DB="${LOCAL_DATABASE_URL:-}"
if [[ -z "$DB" ]]; then
  echo "Set LOCAL_DATABASE_URL (e.g. postgresql://postgres@127.0.0.1:5432/kissan_local)" >&2
  exit 1
fi
if ! [[ "$DB" =~ @(localhost|127\.0\.0\.1)(:|/) ]]; then
  echo "Refusing to start: LOCAL_DATABASE_URL must point at localhost / 127.0.0.1" >&2
  exit 1
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export NODE_ENV=development
export DATABASE_URL="$DB" DIRECT_URL="$DB"
export JWT_SECRET="${LOCAL_JWT_SECRET:-kissan_mithar_local_stack_jwt_secret_change_me}"
export INTERNAL_SERVICE_SECRET="${LOCAL_INTERNAL_SECRET:-kissan_mithar_local_stack_internal_secret}"
export CORS_ORIGINS="${LOCAL_CORS_ORIGINS:-*}"
export MOCK_FIREBASE_AUTH=true
export SMS_PROVIDER=mock

B="${LOCAL_PORT_BASE:-4000}"
url() { echo "http://127.0.0.1:$((B + $1))"; }
export MEDIA_SERVICE_URL="$(url 10)" NOTIFICATION_SERVICE_URL="$(url 11)" FIELD_SERVICE_URL="$(url 12)"
export MARKETPLACE_SERVICE_URL="$(url 13)" AI_SERVICE_URL="$(url 14)" IDENTITY_SERVICE_URL="$(url 15)"
export ANALYTICS_SERVICE_URL="$(url 16)" GATEWAY_URL="$(url 0)" API_GATEWAY_URL="$(url 0)"

start() {
  local name="$1" port="$2" entry="$3"
  (cd "$ROOT/services/$name" && PORT="$port" npx tsx watch "$entry" 2>&1 | sed -u "s/^/[$name] /") &
}

start media-service $((B + 10)) src/index.ts
start notification-service $((B + 11)) src/index.ts
start field-service $((B + 12)) src/index.ts
start marketplace-service $((B + 13)) src/index.ts
start agricultural-ai-service $((B + 14)) src/index.ts
start identity-service $((B + 15)) src/index.ts
start analytics-service $((B + 16)) src/index.ts
start api-gateway "$B" src/server.ts

trap 'kill 0' INT TERM EXIT
wait
