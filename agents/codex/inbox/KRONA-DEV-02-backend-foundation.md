# KRONA-DEV-02 — Backend Foundation (security-first): infra, миграции, request context, RLS, health

- **Кому:** codex-2
- **Дата:** 2026-09-04
- **От кого:** владелец проекта
- **Ветка:** `codex/krona-dev-02-backend-foundation`
- **Файл отчёта:** `../done/KRONA-DEV-02-backend-foundation.md`

## 0. Синхронизация (обязательно — агенты на разных машинах)

```bash
git fetch origin
git switch main && git pull --ff-only
git switch -c codex/krona-dev-02-backend-foundation
```
Перед push: `git fetch origin && git rebase origin/main`. Задача зависит от свежего `main` с влитым каркасом KRONA-DEV-01.

## Что нужно сделать

Заложить **security-first** фундамент backend в `apps/api` (Node.js + TypeScript). Порядок в «Кроне» неизменен: изоляция и безопасность идут **до** бизнес-фич (аудит §21, `PILOT-1-DEVELOPMENT-PLAN` F-05/F-06). Реализуются нормативные задачи **F-02, F-04, F-05, F-06, F-14** (в части health).

**1. Локальная инфраструктура (F-02):**
- `docker-compose.yml` для dev: PostgreSQL, Redis, S3-совместимое хранилище (MinIO), Caddy (reverse proxy). Порты 5432/6379 **не** наружу — только внутренняя сеть; наружу 80/443 через Caddy (KRONA-001 §24).
- `.env.example` с именами без значений (секреты не в Git). Раздельные конфиги staging/production не требуются на этом шаге.

**2. Миграции и начальная схема (F-04):**
- Механизм миграций (expand → migrate → contract; без destructive-миграций, ломающих rollback — KRONA-001 §20).
- Начальные таблицы: `tenants`, `users`, `roles`, `user_roles` (минимум для контекста и RBAC-фундамента). ULID (`VARCHAR(26)`) как PK (реестр `identifiers.primary_key`); деньги, если появятся, — `BIGINT` minor units + `currency_code` (никогда `decimal/float` для денег).
- Таблица `tenants` включает `default_locale`, `configuration_version` (KRONA-003 §43–44).

**3. Request Context (F-05):**
- Единый контекст запроса: `tenant_id`, `user_id`, роль/permissions, locale, request_id — пробрасывается во все слои. Транзакция открывается в application-слое, один use case — одна транзакция (`PILOT-1-CODEBASE-LAYOUT`).

**4. Tenant isolation через RLS (F-06):**
- PostgreSQL Row-Level Security на tenant-scoped таблицах: изоляция обеспечивается **и** `tenant_id`, **и** RLS (ADR-002, `08-MULTITENANCY`) — RLS не заменяется фильтром приложения.
- Роль приложения работает под RLS; отдельная роль владельца таблиц/`BYPASSRLS` — только для миграций.

**5. Health (F-14, часть):** endpoints `/health` (процесс жив) и `/ready` (зависимости — БД/Redis — доступны).

## Границы

- **Не** реализовывать бизнес-домены (CRM/Orders/Finance) — это следующие срезы.
- **Не** реализовывать auth-провайдеры/JWT целиком (F-07) — здесь только контекст и изоляция; auth — отдельной задачей. Если нужен минимальный stub аутентификации для проброса `user_id` — сделать явный dev-stub и пометить как временный.
- **Не** трогать frontend (`apps/admin`), нормативные `docs/*`, ADR, docs-CI. Замеченное — списком в отчёт.
- **Не** менять монорепо-каркас и его CI-джоб (владелец каркаса — KRONA-DEV-01); добавлять только backend-специфичное.

## Как проверить результат

- `docker compose up` поднимает postgres/redis/minio/caddy; `apps/api` стартует; `/health` и `/ready` отвечают корректно (ready = красный, если БД недоступна).
- Миграции применяются на пустую БД и откатываются.
- **Доказательство изоляции (ключевое):** тест, где под ролью приложения запрос из tenant A **не видит** строки tenant B даже при снятом application-фильтре (RLS держит); и тест, который **обнаруживает** отключение RLS. Критерий сформулирован как в F-15 (см. `PILOT-1-DEVELOPMENT-PLAN`, уже исправленную формулировку).
- 5432/6379 недоступны с хоста снаружи docker-сети.
- Кодовые джобы CI (lint/typecheck/test) зелёные; docs-CI не сломан.

## Контекст и ограничения

- **Зависимость:** стартует после мержа **KRONA-DEV-01** (монорепо-каркас существует). Пока каркас не влит — можно готовить scaffold-независимые артефакты: `docker-compose.yml`, `Caddyfile`, `.env.example`, SQL-миграции и RLS-политики как файлы; интеграция в `apps/api` — после мержа DEV-01. Зафиксировать в отчёте, что сделано до/после.
- Спеки/нормативы: `docs/pilot1/PILOT-1-DEVELOPMENT-PLAN.md` (F-02/F-04/F-05/F-06/F-14/F-15), `docs/08-MULTITENANCY.md`, `docs/09-SECURITY-ARCHITECTURE.md`, `docs/07-DATABASE-ARCHITECTURE.md`, `docs/12-EVENT-ENGINE.md` (outbox — следующей задачей), `architecture-decisions.yaml` (ADR-002, money, ULID), `docs/krona/KRONA-001-INFRASTRUCTURE.md` (сеть/секреты/firewall).
- Открытые контрактные решения (не реализовывать до принятия владельцем): PA-07 (транспорт денег), PA-08 (конкурентность/идемпотентность), PA-09 (события vs транзакция) — `docs/REVIEW-FINDINGS-2026-08-31.md`.
- Ветка `codex/...`, PR в `main`. **Не мержить самому** — приёмка рецензентом (claude); запись на доске `agents/assignments.yaml` до начала (операционная модель).
- Если что-то не определено — «не определено» в отчёт, без правдоподобной выдумки.
