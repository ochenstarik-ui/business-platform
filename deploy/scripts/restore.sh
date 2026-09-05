#!/usr/bin/env bash
# ==============================================================================
# Business Platform - Restore Script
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

PROJECT_ROOT="${PROJECT_ROOT:-${ROOT_DIR}}"
DATA_DIR="${DATA_DIR:-${PROJECT_ROOT}/data}"
BACKUPS_DIR="${BACKUPS_DIR:-${PROJECT_ROOT}/backups}"
COMPOSE_FILE="${DEPLOY_DIR}/docker-compose.prod.yml"

AUTO_CONFIRM=0
BACKUP_TARGET=""

for arg in "$@"; do
    case "${arg}" in
        -y|--yes)
            AUTO_CONFIRM=1
            ;;
        *)
            if [[ -z "${BACKUP_TARGET}" ]]; then
                BACKUP_TARGET="${arg}"
            fi
            ;;
    esac
done

if [[ -z "${BACKUP_TARGET}" ]]; then
    # Find latest backup
    LATEST_BUNDLE="$(find "${BACKUPS_DIR}" -maxdepth 1 -name "business_backup_*.tar.gz" -type f | sort -r | head -n 1)"
    if [[ -z "${LATEST_BUNDLE}" ]]; then
        echo "ERROR: No backup found in '${BACKUPS_DIR}'"
        exit 1
    fi
    BACKUP_TARGET="${LATEST_BUNDLE}"
fi

if [[ ! -f "${BACKUP_TARGET}" && ! -d "${BACKUP_TARGET}" ]]; then
    echo "ERROR: Backup target '${BACKUP_TARGET}' not found."
    exit 1
fi

echo "=== [BUSINESS PLATFORM RESTORE] ==="
echo "Selected backup: ${BACKUP_TARGET}"

WORK_DIR=""
if [[ -f "${BACKUP_TARGET}" ]]; then
    TMP_EXTRACT="$(mktemp -d "${BACKUPS_DIR}/.restore_tmp_XXXXXX")"
    # shellcheck disable=SC2064
    trap "rm -rf '${TMP_EXTRACT}'" EXIT
    echo "--> Extracting backup archive..."
    tar -xzf "${BACKUP_TARGET}" -C "${TMP_EXTRACT}"
    BACKUP_FOLDER="$(ls "${TMP_EXTRACT}" | head -n 1)"
    WORK_DIR="${TMP_EXTRACT}/${BACKUP_FOLDER}"
else
    WORK_DIR="${BACKUP_TARGET}"
fi

# Checksums verification
echo "--> Verifying SHA-256 checksums..."
if [[ -f "${WORK_DIR}/SHA256SUMS" ]]; then
    (
        cd "${WORK_DIR}"
        sha256sum -c SHA256SUMS
    )
    echo "    Checksum verification OK."
else
    echo "    WARNING: No SHA256SUMS found in backup folder."
fi

if [[ -f "${WORK_DIR}/manifest.json" ]]; then
    echo "--> Backup manifest details:"
    cat "${WORK_DIR}/manifest.json"
fi

if [[ ${AUTO_CONFIRM} -eq 0 ]]; then
    read -r -p "CAUTION: This will overwrite existing database and storage data. Continue? (y/N) " answer
    if [[ ! "${answer}" =~ ^[Yy]$ ]]; then
        echo "Restore cancelled by user."
        exit 0
    fi
fi

# 1. Stop write services
echo "--> Stopping API and Worker services..."
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" stop api worker

# 2. Restore PostgreSQL
echo "--> Restoring PostgreSQL database '${POSTGRES_DB}'..."
if [[ -f "${WORK_DIR}/postgres.sql.gz" ]]; then
    # Terminate active connections
    docker exec business-postgres psql -U "${POSTGRES_USER}" -d postgres -c "
        SELECT pg_terminate_backend(pid) 
        FROM pg_stat_activity 
        WHERE datname = '${POSTGRES_DB}' AND pid <> pg_backend_pid();
    " >/dev/null 2>&1 || true

    # Recreate database
    docker exec business-postgres psql -U "${POSTGRES_USER}" -d postgres -c "DROP DATABASE IF EXISTS \"${POSTGRES_DB}\";"
    docker exec business-postgres psql -U "${POSTGRES_USER}" -d postgres -c "CREATE DATABASE \"${POSTGRES_DB}\";"

    # Restore content
    gunzip -c "${WORK_DIR}/postgres.sql.gz" | docker exec -i business-postgres psql -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" >/dev/null
    echo "    Database restored successfully."
else
    echo "ERROR: postgres.sql.gz not found in backup directory."
    exit 1
fi

# 3. Restore MinIO
echo "--> Restoring MinIO data directory '${DATA_DIR}/minio'..."
if [[ -f "${WORK_DIR}/minio_data.tar.gz" ]]; then
    mkdir -p "${DATA_DIR}/minio"
    # Clean previous MinIO data to avoid ghost objects
    rm -rf "${DATA_DIR}/minio:?/*" 2>/dev/null || true
    tar -xzf "${WORK_DIR}/minio_data.tar.gz" -C "${DATA_DIR}/minio" 2>/dev/null || true
    echo "    MinIO data restored."
fi

# 4. Restart services
echo "--> Restarting API and Worker services..."
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" up -d api worker

# 5. Run health check
echo "--> Waiting for services to stabilize..."
sleep 5

echo "--> Verifying health after restore..."
"${SCRIPT_DIR}/healthcheck.sh"

echo "=== RESTORE COMPLETED SUCCESSFULLY ==="
exit 0