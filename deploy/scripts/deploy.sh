#!/usr/bin/env bash
# ==============================================================================
# Business Platform - Production Deployment Script
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
ROOT_DIR="$(cd "${DEPLOY_DIR}/.." && pwd)"

ENV_FILE="${1:-${DEPLOY_DIR}/.env}"
if [[ ! -f "${ENV_FILE}" && -f "${ROOT_DIR}/../secrets/.env" ]]; then
    ENV_FILE="${ROOT_DIR}/../secrets/.env"
elif [[ ! -f "${ENV_FILE}" && -f "${ROOT_DIR}/secrets/.env" ]]; then
    ENV_FILE="${ROOT_DIR}/secrets/.env"
fi

if [[ ! -f "${ENV_FILE}" ]]; then
    echo "ERROR: Environment file not found at '${ENV_FILE}'"
    echo "Please copy '${DEPLOY_DIR}/.env.example' to '${ENV_FILE}' and set secure secrets."
    exit 1
fi

echo "=== [BUSINESS PLATFORM PRODUCTION DEPLOYMENT] ==="
echo "Loading environment from: ${ENV_FILE}"
# shellcheck disable=SC1090
source "${ENV_FILE}"

# 1. Validation of mandatory secrets
echo "--> Validating required configuration..."
REQUIRED_VARS=(
    "POSTGRES_DB"
    "POSTGRES_USER"
    "POSTGRES_PASSWORD"
    "APP_DATABASE_PASSWORD"
    "DATABASE_URL"
    "MIGRATION_DATABASE_URL"
    "SESSION_SIGNING_SECRET"
    "CONTACT_CURSOR_SECRET"
    "AUTH_RATE_LIMIT_SECRET"
    "MINIO_ROOT_USER"
    "MINIO_ROOT_PASSWORD"
)

for var in "${REQUIRED_VARS[@]}"; do
    val="${!var:-}"
    if [[ -z "${val}" ]]; then
        echo "ERROR: Missing required environment variable '${var}'"
        exit 1
    fi
    if [[ "${val}" == CHANGEME* ]]; then
        echo "ERROR: Variable '${var}' contains template value '${val}'. Please set a real secure secret."
        exit 1
    fi
done

if ! [[ "${APP_DATABASE_PASSWORD}" =~ ^[A-Za-z0-9_-]{32,128}$ ]]; then
    echo "ERROR: APP_DATABASE_PASSWORD must be a 32-128 character base64url string matching '^[A-Za-z0-9_-]{32,128}$'"
    exit 1
fi

# 2. Directory structure initialization
PROJECT_ROOT="${PROJECT_ROOT:-${ROOT_DIR}}"
DATA_DIR="${DATA_DIR:-${PROJECT_ROOT}/data}"
BACKUPS_DIR="${BACKUPS_DIR:-${PROJECT_ROOT}/backups}"
LOGS_DIR="${LOGS_DIR:-${PROJECT_ROOT}/logs}"
SECRETS_DIR="${SECRETS_DIR:-${PROJECT_ROOT}/secrets}"

echo "--> Setting up directory structure at '${PROJECT_ROOT}'..."
mkdir -p "${DATA_DIR}/postgres" "${DATA_DIR}/minio" "${BACKUPS_DIR}" "${LOGS_DIR}" "${SECRETS_DIR}"
chmod 700 "${SECRETS_DIR}" 2>/dev/null || true
chmod 750 "${DATA_DIR}" "${BACKUPS_DIR}" "${LOGS_DIR}" 2>/dev/null || true

# 3. Build containers
COMPOSE_FILE="${DEPLOY_DIR}/docker-compose.prod.yml"
echo "--> Building production container images..."
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" build

# 4. Start database and storage dependencies
echo "--> Starting database and core services (PostgreSQL, Redis, MinIO)..."
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" up -d postgres redis minio

echo "--> Waiting for database to become healthy..."
RETRIES=30
until docker exec business-postgres pg_isready -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" >/dev/null 2>&1 || [ $RETRIES -eq 0 ]; do
    echo "  waiting for postgres ($RETRIES left)..."
    sleep 2
    RETRIES=$((RETRIES-1))
done

if [ $RETRIES -eq 0 ]; then
    echo "ERROR: PostgreSQL failed to become ready within timeout"
    docker logs business-postgres --tail 50
    exit 1
fi

# 5. Run database migrations
echo "--> Running database migrations..."
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" run --rm migrate

# 6. Start application services
echo "--> Starting API, Worker, and Web Admin services..."
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" up -d api worker web

# 7. Execute post-deployment diagnostic healthcheck
echo "--> Waiting for services to initialize..."
sleep 5

echo "--> Running post-deployment health check..."
"${SCRIPT_DIR}/healthcheck.sh"

echo "=== DEPLOYMENT COMPLETED SUCCESSFULLY ==="
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" ps
