# Business Platform

Единая операционная платформа для малого и среднего бизнеса с общими данными о клиентах, товарах, заказах, оплатах и остатках.

## Статус

**Phase: Pilot 1 specification baseline, консолидирован.** Контракты первой поставки написаны и исполнимы. Оценка готовности — `ARCHITECTURE-REVIEW.md`, §9: **Ready for Pilot 1 implementation** с двумя оговорками, обе продуктовые — сценарии не подтверждены реальными компаниями, нагрузочные цели не подтверждены прогоном.

Комплект прошёл сквозную консолидацию: устранены расхождения, при которых два нормативных документа давали разные ответы на один вопрос (`CONSISTENCY-REPORT-v3.md`).

## Pilot 1

**Целевая вертикаль:** малый товарный бизнес/e-commerce, 10–50 сотрудников, 1–3 склада.

**Процессы:**

1. `Contact/Company → Deal → Order`.
2. `Order → Payment → Reservation → Shipment → Finance/Stock ledgers`.

**Входит:** Core, CRM Lite, Catalog, Orders, Inventory Lite, Finance Lite, REST/OpenAPI, CSV import и web admin.

**Отложено за пределы первой поставки:** CMS и Page Builder, Procurement, Production, POS, Delivery, Marketing, Communications, Analytics Builder, Marketplace, desktop- и mobile-клиенты, Document Intelligence, Banking, Tax Engine, Access Control и Attendance, Collaboration Suite, Local Node.

Всё перечисленное входит в **целевую архитектуру** и обязательно к реализации — вопрос очерёдности, а не необходимости.

## С чего начинать чтение

1. [BUSINESS-PLATFORM-SPECIFICATION.md](BUSINESS-PLATFORM-SPECIFICATION.md) — обязательный scope и правила Pilot 1.
2. [REQUIREMENTS-COVERAGE.md](REQUIREMENTS-COVERAGE.md) — трассировка требований, контрактов и тестов.
3. [docs/pilot1/README.md](docs/pilot1/README.md) — нормативные контракты Pilot 1: ERD, машины состояний, RBAC, инварианты, события, ошибки, импорт, нагрузка.
4. [api/openapi.yaml](api/openapi.yaml) — исполнимый REST-контракт Pilot 1.
5. [docs/47-MVP.md](docs/47-MVP.md) — границы MVP/Pilot 1.
6. [docs/48-ROADMAP.md](docs/48-ROADMAP.md) — delivery roadmap и future horizons.
7. [docs/99-PILOT-1-DELIVERY-PLAN.md](docs/99-PILOT-1-DELIVERY-PLAN.md) — этапы, команда и stage gates.
8. [docs/pilot1/PILOT-1-DEVELOPMENT-PLAN.md](docs/pilot1/PILOT-1-DEVELOPMENT-PLAN.md) — план разработки: задачи, зависимости, критический путь, риски.
9. [docs/DOCUMENT-MAP.md](docs/DOCUMENT-MAP.md) — классификация каждого документа по нормативности и вхождению в Pilot 1.
10. [docs/37-DESIGN-SYSTEM.md](docs/37-DESIGN-SYSTEM.md) и [Branding Architecture](docs/BRANDING-ARCHITECTURE.md) — визуальный baseline и brand assets.
10. [docs/03-ARCHITECTURE-OVERVIEW.md](docs/03-ARCHITECTURE-OVERVIEW.md) — целевая архитектура.
11. [docs/50-ADR-INDEX.md](docs/50-ADR-INDEX.md) — принятые архитектурные решения.
12. [VALIDATION-REPORT.md](VALIDATION-REPORT.md) — результат проверки комплекта.

## Структура репозитория

```
BUSINESS-PLATFORM-SPECIFICATION.md   мастер-спецификация: часть A и часть B
architecture-decisions.yaml          машиночитаемый реестр решений
AGENTS.md                            правила работы для ИИ-агентов
agents/                              состав агентов и доска задач
assets/brand/                        логотип, иконки, манифест с контрольными суммами
REQUIREMENTS-COVERAGE.md             трассировка требований
CONSISTENCY-REPORT-v3.md             отчёт консолидации: что и почему исправлено
api/openapi.yaml                     исполнимый REST-контракт Pilot 1
docs/pilot1/                         нормативные контракты первой поставки
docs/00..98-*.md                     целевая архитектура платформы
docs/DOCUMENT-MAP.md                 классификация документов
docs/adr/                            принятые архитектурные решения
docs/erd/                            reference-ERD по доменам
scripts/check-docs.mjs               проверка согласованности комплекта
scripts/apply-normative-status.mjs   простановка баннеров нормативного статуса
scripts/tasks.mjs                    раздача задач плана нескольким агентам
```

## Параллельная работа агентов

```bash
npm run tasks list        # какие задачи доступны прямо сейчас
npm run tasks dispatch    # предложить набор для параллельной работы
```

Диспетчер читает граф зависимостей из плана разработки и учитывает группы несовместимости — задачи, правящие одни и те же файлы, не выдаются разным исполнителям одновременно. Роли и правила приёмки — [`docs/pilot1/PILOT-1-AGENT-OPERATING-MODEL.md`](docs/pilot1/PILOT-1-AGENT-OPERATING-MODEL.md).

## Разработка и запуск (Monorepo)

Кодовая база организована в виде монорепозитория (npm workspaces) согласно [`docs/pilot1/PILOT-1-CODEBASE-LAYOUT.md`](docs/pilot1/PILOT-1-CODEBASE-LAYOUT.md):

```bash
npm install        # чистая установка зависимостей с package-lock.json
npm run build      # сборка TypeScript всех пакетов и приложений (tsc --build)
npm run typecheck  # строгая проверка типов (strict mode)
npm run lint       # проверка стилей и архитектурных границ модулей (eslint-plugin-boundaries)
npm run test       # запуск Vitest unit и boundary тестов
npm run check      # полный цикл верификации спецификации, типов, линтера и тестов
```

Структура пакетов:
- `packages/core` — ядро (ULID, Money BigInt, RequestContext, PlatformError, Result, DomainEvent);
- `packages/modules/*` — изолированные доменные модули (CRM, Catalog, Orders, Inventory, Finance, Tasks, Import);
- `packages/contracts`, `packages/db`, `packages/ui`, `packages/config` — инфраструктурные и контрактные пакеты;
- `apps/api`, `apps/worker`, `apps/admin` — приложения бэкенда, фоновых воркеров и SPA админки;
- `tools/seed`, `tools/k6` — утилиты сидирования и нагрузочного тестирования.

## Проверка комплекта

```bash
npm run check
```

Скрипт проверяет внутренние ссылки, кодировку, синхронность ADR-индекса, отсутствие запрещённых типов для денег, наличие обязательных артефактов, соответствие реестру архитектурных решений, а также выполняет сборку, тайпчекинг, линтинг границ модулей и запуск Vitest. То же выполняется в CI на каждый push и pull request.


## Архитектурный baseline

Машиночитаемый свод — [`architecture-decisions.yaml`](architecture-decisions.yaml). Он является источником для автоматических проверок: документ, в котором снова появится отменённое решение, уронит CI.

- Modular Monolith с bounded contexts.
- Node.js LTS + TypeScript, React + TypeScript.
- PostgreSQL 16: shared schema, `tenant_id`, RLS. Идентификаторы — ULID.
- Job/Event Infrastructure: transactional outbox + Redis и BullMQ, retry, DLQ. Отдельного брокера сообщений в baseline нет.
- REST v1 + OpenAPI 3.1. GraphQL — возможный будущий BFF, в baseline не входит.
- S3-совместимое хранилище файлов.
- Деньги: `BIGINT` в минимальных единицах + ISO 4217 `currency_code`.
- Сервер работает на **Windows и Linux равноправно**; выбор ОС — решение развёртывания.

## Два уровня документации

| Уровень | Что это | Где |
|---|---|---|
| **Target Architecture** | утверждённые требования целевой платформы | `BUSINESS-PLATFORM-SPECIFICATION.md`, часть A; `docs/00–98` |
| **Pilot 1 Baseline** | обязательный объём первой поставки | `BUSINESS-PLATFORM-SPECIFICATION.md`, часть B; `docs/pilot1/`; `api/openapi.yaml` |

Каждый документ `docs/` несёт баннер статуса. Запись `Target Architecture: Required` + `Pilot 1: Deferred` означает «обязательно к реализации, но не в первой поставке» — это **не** синоним «необязательно». Полная классификация — [`docs/DOCUMENT-MAP.md`](docs/DOCUMENT-MAP.md).

## Правило приоритета документов

Предмет спора определяет шкалу. Смешивать их нельзя: ADR не может расширить объём поставки, а мастер-спецификация не может отменить принятое техническое решение.

**Технические решения** — как устроено (БД, API, очереди, типы данных, ОС):

1. Accepted ADR;
2. `architecture-decisions.yaml`;
3. доменная документация `docs/`;
4. Reference-материалы.

**Объём и очерёдность** — что и когда делаем:

1. `BUSINESS-PLATFORM-SPECIFICATION.md` (часть B для Pilot 1, часть A для целевой платформы);
2. контракты `docs/pilot1/` — для Pilot-специфичного поведения;
3. `docs/47-MVP.md`, `docs/48-ROADMAP.md`;
4. доменная документация `docs/`;
5. Reference-материалы.

Расхождение ADR и реестра считается дефектом реестра и проверяется автоматически. Расхождение документа с любым из них — дефект документа.
