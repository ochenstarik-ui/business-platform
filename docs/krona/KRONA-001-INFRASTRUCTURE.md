# KRONA-001 — Infrastructure Foundation & Release Management

<!-- normative:start -->
> **Reference** · **Pilot 1: Not applicable**  
> Авторская спецификация разработки (KRONA-серия). Реализационный ориентир, не нормативный контракт: при конфликте с нормативными `docs/*` и ADR приоритет у них (объём и технические решения). Индекс и сверка — `README.md`.
<!-- normative:end -->

**Проект:** Бизнес-экосистема «Крона»  
**Статус:** готово к постановке в разработку  
**Дата:** 2026-09-04

## 1. Цель

Создать базовую инфраструктуру разработки и доставки релизов «Кроны»:

```text
Разработка → GitHub → Staging → Тестирование → GitHub Release → Production
                                             ↓
                                  Backup → Update → Health Check
                                             ↓
                                      Rollback при ошибке
```

Эта инфраструктура должна стать фундаментом для всех последующих модулей: CRM, AI, Marketing, Analytics, Finance, Content Studio и интеграций.

## 2. Окружения

### STAGING / TEST

Ubuntu-сервер с публичным доступом через `ochenstarik.ru`.

На нём:
- ведётся разработка;
- автоматически разворачиваются тестовые сборки;
- проводится интеграционное тестирование;
- проверяются миграции;
- тестируются новые модули;
- проверяется Update Center.

Staging должен максимально повторять Production по архитектуре.

Рекомендуемые поддомены:

```text
krona.ochenstarik.ru
api.krona.ochenstarik.ru
admin.krona.ochenstarik.ru
files.krona.ochenstarik.ru
monitor.krona.ochenstarik.ru
```

Существующий тестовый модуль на другом поддомене не трогать без необходимости.

### PRODUCTION

Отдельный Ubuntu-сервер и отдельный основной домен.

Production получает только стабильные GitHub Releases.

Нельзя обновлять Production напрямую из `develop`, feature-ветки или случайного commit.

## 3. Общий pipeline

```text
Developer / Antigravity / AI agents
                ↓
          feature branch
                ↓
            GitHub PR
                ↓
             develop
                ↓
        GitHub Actions CI
                ↓
       AUTO DEPLOY STAGING
                ↓
       krona.ochenstarik.ru
                ↓
      tests + manual testing
                ↓
               main
                ↓
           version tag
                ↓
          GitHub Release
                ↓
      Production Update Center
                ↓
      manual / scheduled update
                ↓
 backup → verify → migrate → deploy
                ↓
           health checks
            ↓       ↓
           OK     FAILURE
            ↓       ↓
        ACTIVE   ROLLBACK
```

## 4. Базовый стек

```text
Ubuntu LTS
Docker
Docker Compose
Caddy
PostgreSQL
Redis
S3-compatible storage
Krona Web
Krona API
Krona Worker
Krona Updater
Backup subsystem
Monitoring
```

Позже:

```text
AI Gateway
Content Worker
Media Renderer
Scheduler
Notification Worker
Integration Workers
```

## 5. Docker Compose

Рекомендуется:

```text
docker-compose.yml
docker-compose.staging.yml
docker-compose.production.yml
```

Application images одинаковые. Отличаются только:
- domain;
- secrets;
- storage;
- resource limits;
- logging;
- monitoring;
- backup settings.

## 6. Сервисы

Первоначально:

```text
krona-web
krona-api
krona-worker
postgres
redis
object-storage
reverse-proxy
krona-updater
```

## 7. Структура серверных каталогов

```text
/opt/krona/
│
├── current/
├── releases/
│   ├── 0.1.0/
│   ├── 0.1.1/
│   └── 0.2.0/
├── config/
│   ├── app.env
│   ├── database.env
│   ├── redis.env
│   └── secrets/
├── data/
│   ├── postgres/
│   ├── redis/
│   ├── uploads/
│   └── media/
├── backups/
├── logs/
└── updater/
```

Secrets не хранить в Git.

## 8. Git branching model

```text
main
develop
feature/*
hotfix/*
```

`develop` — интеграционная ветка и источник автодеплоя на staging.  
`main` — только стабильные версии и production releases.

## 9. Staging Auto Deploy

При merge/push в `develop`:

```text
GitHub Actions
↓
lint
↓
typecheck
↓
unit tests
↓
integration tests
↓
OpenAPI validation
↓
build images
↓
push GHCR
↓
deploy staging
↓
database migrations
↓
health checks
↓
smoke tests
```

## 10. GitHub Container Registry

Использовать:

```text
ghcr.io/ochenstarik-ui/krona-web:<version>
ghcr.io/ochenstarik-ui/krona-api:<version>
ghcr.io/ochenstarik-ui/krona-worker:<version>
```

Production должен использовать immutable version tags.

## 11. Production Release

После успешного тестирования:

```text
develop → PR → main → tag → GitHub Release
```

Использовать Semantic Versioning:

```text
v0.1.0
v0.1.1
v0.2.0
```

## 12. Release Channels

```text
nightly
beta
stable
```

Рекомендуется:

```text
STAGING    → beta
PRODUCTION → stable
```

## 13. Состав Release

Каждый release:

```text
release-manifest.json
CHANGELOG.md
checksums.txt
signature
SBOM
migration metadata
compatibility metadata
```

Пример `release-manifest.json`:

```json
{
  "version": "0.4.2",
  "channel": "stable",
  "published_at": "2026-09-10T18:00:00Z",
  "min_updater_version": "1.1.0",
  "images": {
    "api": "ghcr.io/ochenstarik-ui/krona-api:0.4.2",
    "web": "ghcr.io/ochenstarik-ui/krona-web:0.4.2",
    "worker": "ghcr.io/ochenstarik-ui/krona-worker:0.4.2"
  },
  "database": {
    "migration_required": true
  },
  "backup_required": true,
  "health_checks": [
    "/health",
    "/ready"
  ]
}
```

## 14. Production Update Center

В админке:

```text
Администрирование
→ Система
→ Обновления
```

UI:

```text
Текущая версия: 0.4.1
Доступная версия: 0.4.2

Что изменилось:
✓ AI Gateway
✓ исправление CRM
✓ новый отчёт
✓ security fixes

[Changelog]
[Создать резервную копию]
[Обновить сейчас]
[Запланировать]
```

## 15. Автоматические обновления

```text
○ Выключены
○ Только security fixes
● Stable releases

Время установки:
02:00
```

Timezone задаётся настройками сервера/организации.

## 16. Krona Updater

Updater должен быть отдельным системным сервисом:

```text
krona-updater.service
```

Он не должен зависеть от работоспособности `krona-api`.

## 17. Update State Machine

```text
IDLE
↓
CHECKING
↓
UPDATE_AVAILABLE
↓
PREPARING
↓
VERIFYING
↓
BACKING_UP
↓
DOWNLOADING
↓
MIGRATING
↓
DEPLOYING
↓
HEALTH_CHECKING
├── SUCCESS → ACTIVE
└── FAILURE → ROLLING_BACK → RESTORED
```

## 18. Алгоритм обновления

```text
CHECK_UPDATE
↓
DOWNLOAD_MANIFEST
↓
VERIFY_SIGNATURE
↓
VERIFY_CHECKSUM
↓
VERIFY_COMPATIBILITY
↓
CHECK_DISK_SPACE
↓
BACKUP
↓
PULL_IMAGES
↓
MAINTENANCE / QUIESCE
↓
DATABASE MIGRATION
↓
START NEW VERSION
↓
HEALTH CHECK
↓
SMOKE TEST
↓
SUCCESS
```

## 19. Rollback

При ошибке:

```text
STOP NEW VERSION
↓
RESTORE PREVIOUS APP VERSION
↓
RESTORE DB если это безопасно и предусмотрено
↓
START PREVIOUS VERSION
↓
VERIFY
↓
ALERT ADMIN
```

Хранить несколько предыдущих релизов.

## 20. Database migrations

Использовать:

```text
expand → migrate → contract
```

Не делать destructive migration в одном релизе, если это ломает rollback.

## 21. Backup

Перед production update автоматически:

```text
/opt/krona/backups/YYYY-MM-DD_HHMMSS/
├── database.dump
├── config.tar
├── release-manifest.json
└── backup-metadata.json
```

Минимальная политика:

```text
pre-release backup
daily DB backup
weekly full backup
retention policy
off-server copy
```

Restore procedure обязательно регулярно тестировать.

## 22. Media / Object Storage

Media Library не копировать целиком перед каждым релизом.

Использовать S3-compatible storage:
- S3;
- MinIO;
- российское S3-compatible cloud storage.

Нужны:
- versioning;
- lifecycle;
- replication/backups.

## 23. Reverse Proxy и HTTPS

Рекомендуется Caddy:
- automatic HTTPS;
- automatic renewal;
- простой reverse proxy;
- меньше ручной настройки.

Nginx допустим как альтернатива.

## 24. Firewall

Открыть наружу:

```text
22
80
443
```

Не открывать:

```text
5432 PostgreSQL
6379 Redis
```

Они доступны только внутренней Docker network.

## 25. SSH Security

Создать:

```text
krona-deploy
```

Использовать:
- SSH keys;
- sudo;
- root SSH disabled;
- password authentication disabled;
- Fail2ban или аналог;
- audit.

## 26. Secrets

Не хранить production `.env` в репозитории.

Примеры секретов:

```text
DB_PASSWORD
JWT_SECRET
GIGACHAT_CLIENT_SECRET
YANDEX_API_KEY
OPENROUTER_API_KEY
SMTP_PASSWORD
S3_SECRET
```

Хранить серверно или в отдельном Secret Store.

## 27. Полное разделение Staging / Production

Разные:
- PostgreSQL;
- Redis;
- buckets;
- JWT secrets;
- API keys;
- OAuth redirect URLs;
- SMTP credentials;
- webhook secrets.

Staging никогда не должен работать с production DB.

## 28. Monitoring

На первом этапе:
- CPU;
- RAM;
- disk;
- containers;
- HTTP availability;
- PostgreSQL;
- Redis;
- queues;
- worker failures;
- backup status;
- updater status.

Позже:

```text
Prometheus
Grafana
Loki
Sentry
OpenTelemetry
```

## 29. Health endpoints

Каждый backend service:

```text
/health
/ready
```

`/health` — процесс жив.  
`/ready` — сервис реально готов обслуживать запросы и dependencies доступны.

## 30. Maintenance Mode

Во время тяжёлых миграций:

```text
Система обновляется
```

Новые write-операции временно блокируются. Workers корректно завершают текущие задачи.

## 31. Blue/Green — позже

Будущий вариант:

```text
BLUE  = current
GREEN = new
```

После проверки Caddy переключается на GREEN.

Для первого этапа необязательно, но архитектура не должна мешать внедрению позже.

## 32. Production deployment policy

Production нельзя обновлять:
- с feature branch;
- с develop;
- с случайного commit;
- из локального архива;
- из неподписанного artifact.

Только release.

## 33. Security checks релиза

Перед production release:
- dependency scan;
- secrets scan;
- container scan;
- SBOM;
- checksums;
- signature;
- tests;
- migration validation;
- manifest validation.

## 34. Admin permissions

```text
system.update.view
system.update.install
system.update.schedule
system.update.rollback
system.backup.create
system.backup.restore
```

Все действия — audit log.

## 35. Notifications

Уведомления:
- новая версия;
- обновление запланировано;
- backup готов;
- update успешен;
- update failed;
- rollback выполнен.

Каналы позже:
- UI;
- email;
- Telegram;
- системные уведомления.

## 36. Что нужно подготовить

### Test server

Нужно:
- IP;
- Ubuntu version;
- SSH access;
- sudo user;
- CPU/RAM/disk;
- текущие Docker/services;
- занятые порты;
- существующие поддомены.

### DNS

Нужен доступ к DNS `ochenstarik.ru`.

В первую очередь:

```text
krona.ochenstarik.ru
api.krona.ochenstarik.ru
```

### Production

Позже:
- IP;
- Ubuntu;
- SSH;
- основной домен;
- DNS access.

### GitHub

Репозиторий:

```text
ochenstarik-ui/business-platform
```

Нужно настроить:
- branch protection;
- GitHub Actions;
- GHCR;
- Environments;
- release permissions;
- deployment secrets.

## 37. GitHub Environments

Создать:

```text
staging
production
```

Secrets разделить.

## 38. Branch protection

`main`:
- PR required;
- checks required;
- no force push;
- no direct delete;
- желательно signed tags/releases.

`develop` тоже защитить от destructive changes.

## 39. Первая задача разработки

# KRONA-001 — Infrastructure Foundation & Release Management

Результат:

```text
✓ staging на ochenstarik.ru
✓ HTTPS
✓ Docker Compose
✓ PostgreSQL
✓ Redis
✓ web/api/worker
✓ GitHub Actions
✓ staging auto-deploy
✓ semantic versioning
✓ GHCR
✓ GitHub Releases
✓ release manifest
✓ production updater
✓ backup
✓ rollback
✓ scheduled update 02:00
✓ Update Center
✓ monitoring baseline
✓ secrets baseline
```

## 40. Порядок реализации

### Phase A — Server Foundation
1. Аудит test server.
2. `krona-deploy`.
3. SSH hardening.
4. Firewall.
5. Docker.
6. Docker Compose.
7. Caddy.
8. DNS.
9. HTTPS.
10. `/opt/krona`.

### Phase B — Application Runtime
1. Web.
2. API.
3. Worker.
4. PostgreSQL.
5. Redis.
6. internal network.
7. health endpoints.

### Phase C — CI/CD
1. Protect branches.
2. Actions.
3. Tests.
4. GHCR.
5. staging deployment.
6. smoke tests.

### Phase D — Release System
1. SemVer.
2. release manifest.
3. changelog.
4. checksums.
5. signatures.
6. SBOM.
7. GitHub Release workflow.

### Phase E — Updater
1. standalone updater;
2. systemd;
3. state machine;
4. release check;
5. verification;
6. pull;
7. migrations;
8. health check;
9. rollback.

### Phase F — Backup
1. DB backup;
2. config backup;
3. off-server copy;
4. retention;
5. restore test.

### Phase G — Update Center
1. current version;
2. available release;
3. changelog;
4. manual install;
5. schedule;
6. auto-update policy;
7. backup;
8. rollback;
9. update history.

### Phase H — Production
1. подготовить production server;
2. развернуть идентичную инфраструктуру;
3. подключить stable channel;
4. first production installation;
5. проверить backup/rollback;
6. monitoring;
7. открыть пользователям.

## 41. Definition of Done

KRONA-001 завершён, когда:

1. `develop` автоматически разворачивается на staging.
2. Staging доступен по HTTPS.
3. Staging и Production полностью разделены по данным.
4. Production release создаётся из `main`.
5. Release имеет manifest/checksum/version.
6. Update Center видит новый stable release.
7. Release можно установить вручную.
8. Release можно запланировать на 02:00.
9. Перед update автоматически создаётся backup.
10. После update выполняется health check.
11. При ошибке срабатывает rollback.
12. Update history доступна администратору.
13. Secrets отсутствуют в Git.
14. PostgreSQL/Redis не доступны из интернета.
15. Restore procedure проверен.
16. Update/backup операции попадают в audit log.

## 42. Архитектурный принцип

Любой новый модуль:

```text
CRM
AI
Marketing
Analytics
Finance
Content Studio
```

проходит один pipeline:

```text
feature
→ PR
→ develop
→ staging
→ validation
→ main
→ release
→ production
```

## 43. Первый практический milestone

Начинать с тестового Ubuntu-сервера:

```text
SERVER AUDIT
↓
DNS
↓
Docker Foundation
↓
Caddy + HTTPS
↓
Krona Runtime
↓
GitHub CI
↓
STAGING AUTO DEPLOY
```

Первый реальный результат:

> `develop` → GitHub Actions → автоматический deployment → `krona.ochenstarik.ru` → health check.

После этого инфраструктура готова принимать первые функциональные модули «Кроны».
