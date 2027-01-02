#!/usr/bin/env bash
# Synthetic integration checks for CI. Does not use university data or Open WebUI.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
NET=askdigi-ci
PG=askdigi-ci-pg
PORTAL=askdigi-ci-portal
STRANDS=askdigi-ci-strands
PG_PORT="${CI_PG_PORT:-5432}"

DIGI_OWNER_PASSWORD="${DIGI_OWNER_PASSWORD:-ciowner}"
DIGI_APP_PASSWORD="${DIGI_APP_PASSWORD:-ciapp}"
DIGI_PG_SUPERUSER_PASSWORD="${DIGI_PG_SUPERUSER_PASSWORD:-cipostgres}"
PORTAL_INTERNAL_KEY="${PORTAL_INTERNAL_KEY:-ci-portal-internal-key}"
DIGI_SECRET_KEY="${DIGI_SECRET_KEY:-$(openssl rand -base64 32)}"
SCHEDULER_API_KEY="${SCHEDULER_API_KEY:-ci-scheduler-key}"
STRANDS_RUNTIME_KEY="${STRANDS_RUNTIME_KEY:-ci-strands-runtime-key}"

cleanup() {
  docker rm -f "$PORTAL" "$STRANDS" "$PG" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker network create "$NET" >/dev/null

docker run -d --name "$PG" --network "$NET" -p "${PG_PORT}:5432" \
  -e POSTGRES_USER=postgres \
  -e POSTGRES_PASSWORD="$DIGI_PG_SUPERUSER_PASSWORD" \
  -e DIGI_OWNER_PASSWORD="$DIGI_OWNER_PASSWORD" \
  -e DIGI_APP_PASSWORD="$DIGI_APP_PASSWORD" \
  -e OWUI_DB_PASSWORD="$DIGI_PG_SUPERUSER_PASSWORD" \
  -v "$ROOT/deployment/aws/init:/docker-entrypoint-initdb.d:ro" \
  postgres:16-alpine >/dev/null

# The official image starts a temporary server for init scripts, then shuts it
# down. Socket pg_isready succeeds during that window, so wait for init to
# finish and for the real server to accept TCP connections.
ready=0
for i in $(seq 1 60); do
  if docker logs "$PG" 2>&1 | grep -q "PostgreSQL init process complete" \
    && docker exec "$PG" pg_isready -h 127.0.0.1 -U postgres -d postgres >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 1
done
if [ "$ready" -ne 1 ]; then
  echo "Postgres did not become ready" >&2
  docker logs "$PG" >&2 || true
  exit 1
fi

docker exec -e PGPASSWORD="$DIGI_PG_SUPERUSER_PASSWORD" "$PG" \
  psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
  -c "CREATE DATABASE course_scheduling;"

docker cp "$ROOT/course-scheduler/db/001_schema.sql" "$PG:/tmp/001_schema.sql"
docker cp "$ROOT/course-scheduler/db/002_import.sql" "$PG:/tmp/002_import.sql"
docker cp "$ROOT/course-scheduler/tests/fixtures/ci_term.sql" "$PG:/tmp/ci_term.sql"
docker exec -e PGPASSWORD="$DIGI_PG_SUPERUSER_PASSWORD" "$PG" \
  psql -U postgres -d course_scheduling -v ON_ERROR_STOP=1 -f /tmp/001_schema.sql
docker exec -e PGPASSWORD="$DIGI_PG_SUPERUSER_PASSWORD" "$PG" \
  psql -U postgres -d course_scheduling -v ON_ERROR_STOP=1 -f /tmp/002_import.sql
docker exec -e PGPASSWORD="$DIGI_PG_SUPERUSER_PASSWORD" "$PG" \
  psql -U postgres -d course_scheduling -v ON_ERROR_STOP=1 -f /tmp/ci_term.sql

if [ "${CI_USE_PREBUILT:-0}" = "1" ]; then
  bash "$ROOT/.github/scripts/load-images.sh"
else
  docker build -t digiworks-portal:ci "$ROOT/deployment/image/portal"
  docker build -t course-scheduler:ci "$ROOT/course-scheduler"
  docker build -t digiworks-strands:ci "$ROOT/deployment/image/portal/strands-runtime"
fi

docker run -d --name "$PORTAL" --network "$NET" \
  -e DIGI_ROLE=customer \
  -e PORTAL_INTERNAL_KEY="$PORTAL_INTERNAL_KEY" \
  -e DIGI_SECRET_KEY="$DIGI_SECRET_KEY" \
  -e DIGI_DATABASE_URL="postgresql://digi_app:${DIGI_APP_PASSWORD}@${PG}:5432/digi" \
  -e DIGI_MIGRATE_URL="postgresql://digi_owner:${DIGI_OWNER_PASSWORD}@${PG}:5432/digi" \
  -e OWUI_BASE_URL="http://127.0.0.1:9" \
  -e OWUI_API_KEY="ci-unused" \
  -e COOKIE_SECURE=false \
  digiworks-portal:ci >/dev/null

for i in $(seq 1 60); do
  if docker exec "$PORTAL" wget -qO- http://127.0.0.1:3000/login >/dev/null 2>&1; then
    break
  fi
  if [ "$i" -eq 60 ]; then
    echo "Portal /login did not return 200" >&2
    docker logs "$PORTAL" >&2 || true
    exit 1
  fi
  sleep 2
done

docker exec -e PGPASSWORD="$DIGI_OWNER_PASSWORD" "$PG" \
  psql -U digi_owner -d digi -tAc "select count(*) from schema_migrations;" | grep -Eq '^[1-9][0-9]*$'

(
  cd "$ROOT/deployment/image/portal"
  if [ ! -d node_modules ]; then
    npm ci --no-audit --no-fund
  fi
  DIGI_MIGRATE_URL="postgresql://digi_owner:${DIGI_OWNER_PASSWORD}@127.0.0.1:${PG_PORT}/digi" \
  DIGI_DATABASE_URL="postgresql://digi_app:${DIGI_APP_PASSWORD}@127.0.0.1:${PG_PORT}/digi" \
    node --test db/tests/tenant-isolation.test.mjs
)

docker run -d --name "$STRANDS" --network "$NET" \
  -e STRANDS_RUNTIME_KEY="$STRANDS_RUNTIME_KEY" \
  digiworks-strands:ci >/dev/null

for i in $(seq 1 30); do
  if docker exec "$STRANDS" python -c "import urllib.request,os; urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8000/health', headers={'X-Runtime-Key': os.environ['STRANDS_RUNTIME_KEY']}), timeout=2)" >/dev/null 2>&1; then
    break
  fi
  if [ "$i" -eq 30 ]; then
    echo "Strands /health did not succeed with the runtime key" >&2
    docker logs "$STRANDS" >&2 || true
    exit 1
  fi
  sleep 1
done

if docker exec "$STRANDS" python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2)" >/dev/null 2>&1; then
  echo "Strands /health succeeded without the runtime key" >&2
  exit 1
fi

(
  cd "$ROOT/course-scheduler"
  PYTHON=python3
  if command -v python3.12 >/dev/null 2>&1; then
    PYTHON=python3.12
  fi
  "$PYTHON" -m venv .venv-ci
  .venv-ci/bin/pip install -q -r requirements-dev.txt
  DATABASE_URL="postgresql://postgres:${DIGI_PG_SUPERUSER_PASSWORD}@127.0.0.1:${PG_PORT}/course_scheduling" \
    .venv-ci/bin/python -m pytest -q tests/test_service_fixture.py
)

echo "Integration checks passed"
