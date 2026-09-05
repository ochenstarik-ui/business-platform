#!/usr/bin/env bash
# ==============================================================================
# Business Platform - Safe Application Update Script
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
ROOT_DIR="$(cd "${DEPLOY_DIR}/.." && pwd)"

ENV_FILE="${ENV_FILE:-${DEPLOY_DIR}/.env}"
if [[ ! -f "${ENV_FILE}" && -f "${ROOT_DIR}/../secrets/.env" ]]; then
    ENV_FILE="${ROOT_DIR}/../secrets/.env"
elif [[ ! -f "${ENV_FILE}" && -f "${ROOT_DIR}/secrets/.env" ]]; then
    ENV_FILE="${ROOT_DIR}/secrets/.env"
fi

if [[ ! -f "${ENV_FILE}" ]]; then
    echo "ERROR: Environment file not found at '${ENV_FILE}'"
    exit 1
fi

# shellcheck disable=SC1090
source "${ENV_FILE}"

COMPOSE_FILE="${DEPLOY_DIR}/docker-compose.prod.yml"
TARGET_REF="${1:-HEAD}"
SKIP_BACKUP="${SKIP_BACKUP:-0}"

echo "=== [BUSINESS PLATFORM UPDATE] ==="
echo "Timestamp: $(date -u +"%Y-%m-%dT%H:%M:%SZ")"

# 1. Automatic pre-update backup
if [[ "${SKIP_BACKUP}" != "1" ]]; then
    echo "--> [1/5] Creating pre-update safety backup..."
    "${SCRIPT_DIR}/backup.sh" "${ENV_FILE}"
else
    echo "--> [1/5] Skipping pre-update backup (SKIP_BACKUP=1)"
fi

# 2. Update repository if requested or in git repo
echo "--> [2/5] Checking Git repository state..."
CURRENT_COMMIT="$(git -C "${ROOT_DIR}" rev-parse --short HEAD 2>/dev/null || echo "unknown")"
echo "    Current commit: ${CURRENT_COMMIT}"

if [[ "${TARGET_REF}" != "HEAD" ]]; then
    echo "    Checking out target ref '${TARGET_REF}'..."
    git -C "${ROOT_DIR}" fetch --all
    git -C "${ROOT_DIR}" checkout "${TARGET_REF}"
fi

NEW_COMMIT="$(git -C "${ROOT_DIR}" rev-parse --short HEAD 2>/dev/null || echo "unknown")"
echo "    Target commit: ${NEW_COMMIT}"

# 3. Build new container images
echo "--> [3/5] Building updated containers..."
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" build

# 4. Run database migrations
echo "--> [4/5] Executing database migrations..."
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" run --rm migrate

# 5. Apply rolling restart
echo "--> [5/5] Recreating and starting updated services..."
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" up -d --remove-orphans

# 6. Verify health
echo "--> Waiting for services to stabilize..."
sleep 5

echo "--> Executing post-update diagnostic check..."
if ! "${SCRIPT_DIR}/healthcheck.sh"; then
    echo "=========================================================="
    echo "CRITICAL: Healthcheck failed after update!"
    echo "Consider running '${SCRIPT_DIR}/rollback.sh' to restore previous state."
    echo "=========================================================="
    exit 1
fi

echo "=== UPDATE COMPLETED SUCCESSFULLY (${CURRENT_COMMIT} -> ${NEW_COMMIT}) ==="
exit 0