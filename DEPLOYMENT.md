# Business Platform — Production Deployment Guide

This document describes the portable, isolated production deployment architecture and operation procedures for **Business Platform**.

---

## 1. Architecture Overview

Business Platform is deployed as an isolated multi-container stack via Docker Compose:

```
 Internet
    │
    ▼ (Ports 80 / 443)
┌─────────────────────────────────────────────────────────────┐
│ Host Reverse Proxy (Caddy / Nginx)                          │
└──────────────┬───────────────────────────────┬──────────────┘
               │ proxy_pass                    │ proxy_pass
               ▼                               ▼
       127.0.0.1:3001                  127.0.0.1:3002
┌──────────────────────────────┐┌──────────────────────────────┐
│ business-web                 ││ business-api                 │
│ (nginx-unprivileged :8080)   ││ (Fastify Node.js :3000)      │
└──────────────┬───────────────┘└──────────────┬───────────────┘
               │                               │
               └───────────────┬───────────────┘
                               │
            ┌──────────────────┴──────────────────┐
            │   business-internal Docker network   │
            └──┬───────────────┬───────────────┬──┘
               │               │               │
               ▼               ▼               ▼
        ┌─────────────┐ ┌─────────────┐ ┌─────────────┐
        │ business-   │ │ business-   │ │ business-   │
        │ postgres    │ │ redis       │ │ minio       │
        │ (PG 16)     │ │ (Redis 7)   │ │ (S3 API)    │
        └─────────────┘ └─────────────┘ └─────────────┘
                               ▲
                               │
                        ┌──────┴──────┐
                        │ business-   │
                        │ worker      │
                        │ (BullMQ)    │
                        └─────────────┘
```

### Key Isolation Guarantees
- **Non-root containers**: Web runs under user `nginx` (UID 101), API/Worker under user `node` (UID 1000).
- **Loopback bindings**: Only `business-web` (`127.0.0.1:3001`) and `business-api` (`127.0.0.1:3002`) bind to localhost. PostgreSQL, Redis, and MinIO have **zero host port exposure**.
- **Resource Constraints**: Strict limits on CPU and RAM for all services prevent noisy neighbor effects.
- **Log Rotation**: Automatic max 10MB x 3 files for all containers via `json-file` driver.
- **Project Isolation**: Named `business-platform` with explicit container prefix `business-*` and dedicated bridge network `business-internal`.

---

## 2. Directory Layout Convention

On the production server, the recommended runtime root is `/home/botmass/business-platform/`:

```
/home/botmass/business-platform/
├── app/                  # Git repository checkout
│   ├── apps/
│   ├── deploy/
│   │   ├── docker-compose.prod.yml
│   │   ├── scripts/
│   │   │   ├── deploy.sh
│   │   │   ├── healthcheck.sh
│   │   │   ├── backup.sh
│   │   │   ├── restore.sh
│   │   │   ├── update.sh
│   │   │   └── rollback.sh
│   │   ├── caddy/
│   │   └── nginx/
│   └── package.json
├── data/                 # Persistent storage (isolated from code)
│   ├── postgres/         # PostgreSQL database cluster
│   └── minio/            # MinIO object storage files
├── secrets/              # Sensitive credentials (chmod 700)
│   └── .env              # Production environment file (chmod 600)
├── backups/              # Automated backup bundles (tar.gz + sha256)
└── logs/                 # Operational and diagnostic logs
```

---

## 3. Initial Setup & Deployment

### Step 1: Clone Repository
```bash
mkdir -p /home/botmass/business-platform
cd /home/botmass/business-platform
git clone https://git.ochenstarik.ru/ochenstarik/business-platform.git app
```

### Step 2: Prepare Secrets
Create `/home/botmass/business-platform/secrets/.env` from the template:
```bash
mkdir -p /home/botmass/business-platform/secrets
chmod 700 /home/botmass/business-platform/secrets
cp /home/botmass/business-platform/app/deploy/.env.example /home/botmass/business-platform/secrets/.env
chmod 600 /home/botmass/business-platform/secrets/.env
```

Edit `/home/botmass/business-platform/secrets/.env` and generate cryptographically secure values:
- `POSTGRES_PASSWORD`: `openssl rand -hex 24`
- `APP_DATABASE_PASSWORD`: `openssl rand -base64 32 | tr -dc 'A-Za-z0-9_-'` *(Must be base64url, 32–128 chars)*
- `SESSION_SIGNING_SECRET`: `openssl rand -hex 32`
- `CONTACT_CURSOR_SECRET`: `openssl rand -hex 32`
- `AUTH_RATE_LIMIT_SECRET`: `openssl rand -hex 32`
- `MINIO_ROOT_PASSWORD`: `openssl rand -hex 24`

### Step 3: Run Deployment Script
```bash
cd /home/botmass/business-platform/app
./deploy/scripts/deploy.sh
```

The deployment script will:
1. Validate required environment variables and password rules.
2. Initialize directory paths with restricted permissions.
3. Build all production images (`web`, `api`, `worker`, `migrate`).
4. Start database dependencies and await readiness.
5. Execute database migrations.
6. Start API, Worker, and Web Admin services.
7. Run comprehensive health diagnostics.

---

## 4. Host Reverse Proxy Integration

### Option A: Caddy
Insert the configuration snippet from `deploy/caddy/Caddyfile.snippet` into the host `/etc/caddy/Caddyfile` or existing Caddy configuration:

```caddy
business.botmass.ochenstarik.ru {
    encode zstd gzip
    reverse_proxy 127.0.0.1:3001
}

api.business.botmass.ochenstarik.ru {
    encode zstd gzip
    reverse_proxy 127.0.0.1:3002
}
```

Reload Caddy:
```bash
caddy reload
# or if running inside a container:
docker exec krona-pilot-reverse-proxy caddy reload --config /etc/caddy/Caddyfile
```

### Option B: Nginx
Use `deploy/nginx/business.conf` placed in `/etc/nginx/sites-available/` and symlinked to `/etc/nginx/sites-enabled/`. Then reload:
```bash
sudo nginx -t && sudo systemctl reload nginx
```

---

## 5. Operations & Maintenance

### Health Checks
Run the automated diagnostic suite at any time:
```bash
/home/botmass/business-platform/app/deploy/scripts/healthcheck.sh
```
Checks container states, healthiness, PostgreSQL ping, Redis ping, MinIO liveness, API `/health` & `/ready`, and Web Admin `/healthz`.

### Updates
To safely update the application with an automatic pre-update backup and zero manual migration steps:
```bash
cd /home/botmass/business-platform/app
./deploy/scripts/update.sh
```
To update to a specific commit or tag:
```bash
./deploy/scripts/update.sh <commit-or-tag>
```

### Backups
Run an on-demand atomic backup:
```bash
/home/botmass/business-platform/app/deploy/scripts/backup.sh
```
Backups are placed in `/home/botmass/business-platform/backups/`:
- `business_backup_<timestamp>.tar.gz`
- Checksum verification file `.sha256`
- Automatic retention policy (default: keeps last 7 backups).

**Automating via Cron:**
```bash
crontab -e
# Run daily backup at 03:00 UTC
0 3 * * * /home/botmass/business-platform/app/deploy/scripts/backup.sh >> /home/botmass/business-platform/logs/cron-backup.log 2>&1
```

### Restoring from Backup
To restore the latest backup:
```bash
/home/botmass/business-platform/app/deploy/scripts/restore.sh
```
To restore a specific backup bundle:
```bash
/home/botmass/business-platform/app/deploy/scripts/restore.sh /home/botmass/business-platform/backups/business_backup_20260905_120000Z.tar.gz
```

### Emergency Rollback
```bash
/home/botmass/business-platform/app/deploy/scripts/rollback.sh [target-commit]
```