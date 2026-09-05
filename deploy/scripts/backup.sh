#!/usr/bin/env bash
# ==============================================================================
# Business Platform - Automated Backup Script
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
    exit 1
fi

# shellcheck disable=SC1090
source "${ENV_FILE}"

PROJECT_ROOT="${PROJECT_ROOT:-${ROOT_DIR}}"
DATA_DIR="${DATA_DIR:-${PROJECT_ROOT}/data}"
BACKUPS_DIR="${BACKUPS_DIR:-${PROJECT_ROOT}/backups}"
BACKUP_RETENTION_COUNT="${BACKUP_RETENTION_COUNT:-7}"

mkdir -p "${BACKUPS_DIR}"

LOCK_FILE="${BACKUPS_DIR}/.backup.lock"
exec 200>"${LOCK_FILE}"
if ! flock -n 200; then
    echo "ERROR: Another backup process is currently running. Exiting."
    exit 1
fi

TIMESTAMP="$(date -u +"%Y%m%d_%H%M%SZ")"
BACKUP_NAME="business_backup_${TIMESTAMP}"
TARGET_DIR="${BACKUPS_DIR}/${BACKUP_NAME}"
mkdir -p "${TARGET_DIR}"

echo "=== [BUSINESS PLATFORM BACKUP: ${BACKUP_NAME}] ==="
echo "Target directory: ${TARGET_DIR}"

# 1. PostgreSQL dump
DB_DUMP_FILE="${TARGET_DIR}/postgres.sql.gz"
echo "--> Dumping PostgreSQL database '${POSTGRES_DB}'..."
if ! docker exec business-postgres pg_dump -U "${POSTGRES_USER}" "${POSTGRES_DB}" | gzip -9 > "${DB_DUMP_FILE}"; then
    echo "ERROR: PostgreSQL dump failed"
    rm -rf "${TARGET_DIR}"
    exit 1
fi
echo "    PostgreSQL dump completed: $(du -h "${DB_DUMP_FILE}" | cut -f1)"

# 2. MinIO storage backup
MINIO_SRC="${DATA_DIR}/minio"
MINIO_ARCHIVE="${TARGET_DIR}/minio_data.tar.gz"
echo "--> Archiving MinIO data directory '${MINIO_SRC}'..."
if [[ -d "${MINIO_SRC}" ]]; then
    tar -czf "${MINIO_ARCHIVE}" -C "${MINIO_SRC}" . 2>/dev/null || true
    echo "    MinIO data archive completed: $(du -h "${MINIO_ARCHIVE}" | cut -f1)"
else
    echo "    WARNING: MinIO data directory '${MINIO_SRC}' does not exist or is empty. Creating empty archive."
    tar -czf "${MINIO_ARCHIVE}" --files-from /dev/null
fi

# 3. Checksums calculation
echo "--> Generating SHA-256 checksums..."
(
    cd "${TARGET_DIR}"
    sha256sum "$(basename "${DB_DUMP_FILE}")" "$(basename "${MINIO_ARCHIVE}")" > SHA256SUMS
)
echo "    Checksums generated."

# 4. Manifest creation
echo "--> Writing backup manifest.json..."
GIT_SHA="unknown"
if git -C "${ROOT_DIR}" rev-parse HEAD >/dev/null 2>&1; then
    GIT_SHA="$(git -C "${ROOT_DIR}" rev-parse HEAD)"
fi

POSTGRES_CONTAINER_ID="$(docker inspect -f '{{.Id}}' business-postgres 2>/dev/null || echo "unknown")"
API_CONTAINER_ID="$(docker inspect -f '{{.Id}}' business-api 2>/dev/null || echo "unknown")"

cat <<EOF > "${TARGET_DIR}/manifest.json"
{
  "backup_name": "${BACKUP_NAME}",
  "timestamp": "${TIMESTAMP}",
  "git_commit": "${GIT_SHA}",
  "database": {
    "db_name": "${POSTGRES_DB}",
    "dump_file": "postgres.sql.gz"
  },
  "minio": {
    "archive_file": "minio_data.tar.gz"
  },
  "containers": {
    "postgres_id": "${POSTGRES_CONTAINER_ID}",
    "api_id": "${API_CONTAINER_ID}"
  }
}
EOF

# 5. Pack into a single bundle archive for easy portability
BUNDLE_ARCHIVE="${BACKUPS_DIR}/${BACKUP_NAME}.tar.gz"
echo "--> Creating final bundle archive: ${BUNDLE_ARCHIVE}..."
tar -czf "${BUNDLE_ARCHIVE}" -C "${BACKUPS_DIR}" "${BACKUP_NAME}"
(
    cd "${BACKUPS_DIR}"
    sha256sum "$(basename "${BUNDLE_ARCHIVE}")" > "${BUNDLE_ARCHIVE}.sha256"
)

# 6. Retention cleanup: keep the last N backups
echo "--> Enforcing backup retention policy (keeping last ${BACKUP_RETENTION_COUNT} backups)..."
find "${BACKUPS_DIR}" -maxdepth 1 -name "business_backup_*.tar.gz" -type f | sort -r | tail -n +$((BACKUP_RETENTION_COUNT + 1)) | while read -r old_bundle; do
    echo "    Removing old bundle: ${old_bundle}"
    rm -f "${old_bundle}" "${old_bundle}.sha256"
    old_dir="${old_bundle%.tar.gz}"
    if [[ -d "${old_dir}" ]]; then
        rm -rf "${old_dir}"
    fi
done

echo "=== BACKUP COMPLETED SUCCESSFULLY: ${BUNDLE_ARCHIVE} ==="
exit 0