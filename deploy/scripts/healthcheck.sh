#!/usr/bin/env bash
# ==============================================================================
# Business Platform - Health & Readiness Diagnostic Script
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
ENV_FILE="${ENV_FILE:-${DEPLOY_DIR}/.env}"

if [[ -f "${ENV_FILE}" ]]; then
    # shellcheck disable=SC1090
    source "${ENV_FILE}"
elif [[ -f "${DEPLOY_DIR}/../secrets/.env" ]]; then
    # shellcheck disable=SC1091
    source "${DEPLOY_DIR}/../secrets/.env"
fi

WEB_PORT="${WEB_PORT:-3001}"
API_PORT="${API_PORT:-3002}"

echo "=== [BUSINESS PLATFORM HEALTHCHECK] ==="
echo "Timestamp: $(date -u +"%Y-%m-%dT%H:%M:%SZ")"

FAILED=0

# 1. Container status check
echo -n "[1/7] Checking Docker container states... "
REQUIRED_CONTAINERS=("business-postgres" "business-redis" "business-minio" "business-api" "business-web" "business-worker")
for container in "${REQUIRED_CONTAINERS[@]}"; do
    STATE="$(docker inspect -f '{{.State.Status}}' "${container}" 2>/dev/null || echo "not_found")"
    if [[ "${STATE}" != "running" ]]; then
        echo "FAIL"
        echo "  ERROR: Container '${container}' is not running (status: ${STATE})"
        FAILED=1
    fi
done
if [[ ${FAILED} -eq 0 ]]; then
    echo "OK (all 6 running)"
fi

# 2. Container healthchecks
echo -n "[2/7] Checking Docker container health statuses... "
HEALTHY_CONTAINERS=("business-postgres" "business-redis" "business-minio" "business-api" "business-web")
for container in "${HEALTHY_CONTAINERS[@]}"; do
    HEALTH="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "${container}" 2>/dev/null || echo "unknown")"
    if [[ "${HEALTH}" != "healthy" && "${HEALTH}" != "none" ]]; then
        echo "FAIL"
        echo "  ERROR: Container '${container}' is unhealthy (health: ${HEALTH})"
        FAILED=1
    fi
done
if [[ ${FAILED} -eq 0 ]]; then
    echo "OK"
fi

# 3. PostgreSQL connectivity
echo -n "[3/7] Probing PostgreSQL ping... "
if docker exec business-postgres pg_isready -q; then
    echo "OK"
else
    echo "FAIL"
    FAILED=1
fi

# 4. Redis ping
echo -n "[4/7] Probing Redis ping... "
REDIS_PONG="$(docker exec business-redis redis-cli ping 2>/dev/null || echo "FAIL")"
if [[ "${REDIS_PONG}" == "PONG" ]]; then
    echo "OK"
else
    echo "FAIL (${REDIS_PONG})"
    FAILED=1
fi

# 5. MinIO liveness
echo -n "[5/7] Probing MinIO liveness... "
if docker exec business-minio curl -sf http://127.0.0.1:9000/minio/health/live >/dev/null 2>&1; then
    echo "OK"
else
    echo "FAIL"
    FAILED=1
fi

# 6. API /health and /ready endpoints
echo -n "[6/7] Probing API endpoints (127.0.0.1:${API_PORT})... "
API_HEALTH_CODE="$(curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:${API_PORT}/health" 2>/dev/null || echo "000")"
if [[ "${API_HEALTH_CODE}" != "200" ]]; then
    echo "FAIL (/health returned HTTP ${API_HEALTH_CODE})"
    FAILED=1
else
    API_READY_RES="$(curl -s "http://127.0.0.1:${API_PORT}/ready" 2>/dev/null || echo "{}")"
    if echo "${API_READY_RES}" | grep -q '"status":"ready"'; then
        echo "OK (/health=200, /ready=200)"
    else
        echo "FAIL (/ready returned: ${API_READY_RES})"
        FAILED=1
    fi
fi

# 7. Web Admin SPA probe
echo -n "[7/7] Probing Web Admin SPA (127.0.0.1:${WEB_PORT})... "
WEB_HEALTH_CODE="$(curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:${WEB_PORT}/healthz" 2>/dev/null || echo "000")"
if [[ "${WEB_HEALTH_CODE}" == "200" ]]; then
    echo "OK (/healthz=200)"
else
    echo "FAIL (/healthz returned HTTP ${WEB_HEALTH_CODE})"
    FAILED=1
fi

echo "---------------------------------------"
if [[ ${FAILED} -eq 0 ]]; then
    echo "RESULT: ALL SERVICES ARE HEALTHY"
    exit 0
else
    echo "RESULT: ONE OR MORE CHECKS FAILED"
    exit 1
fi
