# Business Platform — VPS Migration Runbook

This runbook specifies the end-to-end procedure for migrating the **Business Platform** stack to a fresh, clean Ubuntu 22.04/24.04 VPS with minimal downtime (**target window: 5–15 minutes**).

---

## 1. Migration Overview

```
 [Source VPS: 178.212.13.102]                  [Target Fresh VPS]
┌──────────────────────────────┐              ┌──────────────────────────────┐
│  Phase 1: Pre-Migration       │              │  Phase 1: Provision Target   │
│  - Verify health             │              │  - Install Docker + Compose  │
│                              │              │  - Create user 'botmass'     │
│                              │              │  - Clone repo into app/      │
│                              │              │  - Pre-build images (no down)│
├──────────────────────────────┤              ├──────────────────────────────┤
│  Phase 2: Data Cutover       │   rsync      │  Phase 2: Restore Data       │
│  - Stop API/Worker           ├─────────────►│  - Receive backup bundle     │
│  - Run backup.sh             │  (encrypted) │  - Run restore.sh --yes      │
│                              │              │  - Run healthcheck.sh        │
├──────────────────────────────┤              ├──────────────────────────────┤
│  Phase 3: DNS Switchover     │              │  Phase 3: Route Inbound      │
│  - Update DNS A-records      │              │  - Verify SSL on Caddy/Nginx │
│  - Keep old data intact      │              │  - Complete smoke tests      │
└──────────────────────────────┘              └──────────────────────────────┘
```

---

## 2. Prerequisites & Pre-Migration (Zero Downtime)

### Step 2.1: Target Server Provisioning
On the **New Target VPS** (as `root` or `sudo` user):

```bash
# 1. Update packages and install Docker + Compose plugin
apt-get update && apt-get install -y ca-certificates curl gnupg rsync
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
chmod a+r /etc/apt/keyrings/docker.gpg
echo \
  "deb [arch="$(dpkg --print-architecture)" signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
  "$(. /etc/os-release && echo "$VERSION_CODENAME")" stable" | \
  tee /etc/apt/sources.list.d/docker.list > /dev/null
apt-get update && apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# 2. Create unprivileged 'botmass' user
useradd -m -s /bin/bash botmass
usermod -aG docker botmass

# 3. Setup SSH directory for botmass
mkdir -p /home/botmass/.ssh
cp /root/.ssh/authorized_keys /home/botmass/.ssh/
chown -R botmass:botmass /home/botmass/.ssh
chmod 700 /home/botmass/.ssh && chmod 600 /home/botmass/.ssh/authorized_keys
```

### Step 2.2: Setup Directory Tree & Repository on Target VPS
Log in as `botmass` on the **New Target VPS**:

```bash
mkdir -p /home/botmass/business-platform/{data/postgres,data/minio,secrets,backups,logs}
chmod 700 /home/botmass/business-platform/secrets
chmod 750 /home/botmass/business-platform/data /home/botmass/business-platform/backups /home/botmass/business-platform/logs

# Clone repository
git clone https://git.ochenstarik.ru/ochenstarik/business-platform.git /home/botmass/business-platform/app
```

### Step 2.3: Replicate Secrets & Pre-Build Images on Target VPS
Copy the production `.env` configuration:

```bash
# On Target VPS:
scp botmass@178.212.13.102:/home/botmass/business-platform/secrets/.env /home/botmass/business-platform/secrets/.env
chmod 600 /home/botmass/business-platform/secrets/.env

# Pre-build container images (takes 2-5 minutes, zero downtime on source)
cd /home/botmass/business-platform/app
docker compose --env-file /home/botmass/business-platform/secrets/.env -f deploy/docker-compose.prod.yml build
```

---

## 3. Maintenance Window & Data Migration (Target: 5–10 Minutes)

### Step 3.1: Stop Write Operations on Source Server
On **Source Server (`178.212.13.102`)**:

```bash
cd /home/botmass/business-platform/app
# Stop API and worker to prevent new database transactions
docker compose --env-file ../secrets/.env -f deploy/docker-compose.prod.yml stop api worker
```

### Step 3.2: Create Final Source Backup
```bash
# Generate atomic backup bundle with checksums
./deploy/scripts/backup.sh ../secrets/.env
```
Identify the generated backup file, e.g. `business_backup_20260905_130000Z.tar.gz`.

### Step 3.3: Transfer Backup to Target Server
From **Source Server**:

```bash
LATEST_BACKUP=$(ls -t /home/botmass/business-platform/backups/business_backup_*.tar.gz | head -n 1)
echo "Transferring ${LATEST_BACKUP} to new server..."
rsync -avP "${LATEST_BACKUP}" "${LATEST_BACKUP}.sha256" botmass@<NEW_VPS_IP>:/home/botmass/business-platform/backups/
```

### Step 3.4: Restore Data on Target Server
On **Target Server**:

```bash
cd /home/botmass/business-platform/app

# Start database and storage services first
docker compose --env-file ../secrets/.env -f deploy/docker-compose.prod.yml up -d postgres redis minio

# Restore PostgreSQL and MinIO data
./deploy/scripts/restore.sh --yes

# Verify all services are healthy
./deploy/scripts/healthcheck.sh
```

---

## 4. Traffic Switchover (Target: 2–5 Minutes)

### Step 4.1: Host Reverse Proxy on Target VPS
Ensure reverse proxy (Caddy or Nginx) is installed on the new server:
- Caddy snippet: `deploy/caddy/Caddyfile.snippet`
- Nginx snippet: `deploy/nginx/business.conf`

Ensure SSL certificates are provisioned for:
- `business.botmass.ochenstarik.ru`
- `api.business.botmass.ochenstarik.ru`

### Step 4.2: Update DNS Records
In your DNS provider (e.g., Cloudflare, Reg.ru, or custom nameservers):
- Change `A` record for `business.botmass.ochenstarik.ru` to `<NEW_VPS_IP>`.
- Change `A` record for `api.business.botmass.ochenstarik.ru` to `<NEW_VPS_IP>`.
*(Set TTL to 120–300 seconds prior to migration if possible).*

### Step 4.3: Functional Smoke Verification on New Server
```bash
# Test API ready endpoint
curl -s http://127.0.0.1:3002/ready | grep '"status":"ready"'

# Test Web Admin SPA
curl -s -I http://127.0.0.1:3001/healthz | grep "200 OK"

# Test external HTTPS once DNS propagates (or via Host header)
curl -s -I -H "Host: business.botmass.ochenstarik.ru" http://127.0.0.1:3001/
curl -s -H "Host: api.business.botmass.ochenstarik.ru" http://127.0.0.1:3002/ready
```

---

## 5. Rollback Plan

If critical defects or unrecoverable connectivity issues occur on the new VPS before DNS cutover:
1. Re-start services on the original VPS (`178.212.13.102`):
   ```bash
   cd /home/botmass/business-platform/app
   docker compose --env-file ../secrets/.env -f deploy/docker-compose.prod.yml up -d
   ./deploy/scripts/healthcheck.sh
   ```
2. If DNS had already been changed, revert `A` records back to `178.212.13.102`.

---

## 6. Post-Migration & Cleanup
- Keep the source server intact and running in read-only / standby mode for 24–48 hours.
- Verify scheduled daily backup cron is configured on the new server:
  ```bash
  crontab -e
  0 3 * * * /home/botmass/business-platform/app/deploy/scripts/backup.sh >> /home/botmass/business-platform/logs/cron-backup.log 2>&1
  ```