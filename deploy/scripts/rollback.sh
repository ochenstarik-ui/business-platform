#!/usr/bin/env bash
# ==============================================================================
# Business Platform - Fast Rollback Script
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
TARGET_COMMIT="${1:-}"

echo "=== [BUSINESS PLATFORM ROLLBACK] ==="
echo "Timestamp: $(date -u +"%Y-%m-%dT%H:%M:%SZ")"

# 1. Rollback git code if specified
if [[ -n "${TARGET_COMMIT}" ]]; then
    echo "--> [1/3] Rolling back git repository to '${TARGET_COMMIT}'..."
    git -C "${ROOT_DIR}" checkout "${TARGET_COMMIT}"
    echo "    Rebuilding containers with target code..."
    docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" build
fi

# 2. Database & storage restore from latest safety backup
read -r -p "Do you want to restore the latest database & storage backup? (y/N) " answer
if [[ "${answer}" =~ ^[Yy]$ ]]; then
    echo "--> [2/3] Restoring from latest backup..."
    "${SCRIPT_DIR}/restore.sh" --yes
else
    echo "--> [2/3] Skipping database restore. Restarting containers..."
    docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" up -d
fi

# 3. Post-rollback health verification
echo "--> [3/3] Running post-rollback health check..."
sleep 5
"${SCRIPT_DIR}/healthcheck.sh"

echo "=== ROLLBACK PROCEDURE FINISHED ==="
exit 0