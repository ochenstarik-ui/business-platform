# Document Map

Карта классифицирует каждый документ комплекта. Классификация — не описание жанра, а ответ на вопрос «создаёт ли этот документ обязательство и когда».

## Уровни нормативности

| Уровень | Что означает |
|---|---|
| **Normative Target Architecture** | Утверждённое требование целевой платформы. Обязательно к реализации; срок определяется roadmap. |
| **Normative Pilot** | Обязательный контракт первой поставки. Для Pilot-специфичного поведения имеет приоритет над документами целевой архитектуры. |
| **Reference** | Пояснительный материал. Сам по себе обязательств не создаёт. |
| **Historical** | Сохранено ради контекста. Действующим требованием не является. |

Столбец «Pilot 1» независим от уровня: `Included` — входит в первую поставку, `Deferred` — отложено, `n/a` — неприменимо.

Каждый документ `docs/` несёт тот же статус баннером после заголовка. Баннеры проставляются скриптом `scripts/apply-normative-status.mjs`, поэтому карта и документы не расходятся.

## Корень репозитория

| Документ | Уровень | Pilot 1 |
|---|---|---|
| `BUSINESS-PLATFORM-SPECIFICATION.md` | Normative Target Architecture + Normative Pilot | обе части |
| `architecture-decisions.yaml` | Normative Target Architecture | Included |
| `REQUIREMENTS-COVERAGE.md` | Normative Pilot | Included |
| `PROJECT-STATUS.md` | Reference | n/a |
| `VALIDATION-REPORT.md` | Reference | n/a |
| `CONSISTENCY-REPORT-v3.md` | Reference | n/a |
| `ARCHITECTURE-REVIEW.md` | Reference | n/a |
| `CHANGELOG.md`, `CHANGELOG-v2.md` | Historical | n/a |
| `CONTRIBUTING.md` | Reference | n/a |
| `AGENTS.md` | Reference | n/a |

## Контракты Pilot 1

Все документы `docs/pilot1/` и `api/openapi.yaml` — **Normative Pilot**, `Pilot 1: Included`.

| Документ | Что определяет |
|---|---|
| `PILOT-1-ERD.md` | модель данных, регистры, транзакционные границы |
| `PILOT-1-STATE-MACHINES.md` | состояния и переходы |
| `PILOT-1-RBAC-MATRIX.md` | права и области видимости |
| `PILOT-1-INVARIANTS.md` | инварианты и способ их проверки |
| `PILOT-1-DOMAIN-EVENTS.md` | каталог событий |
| `PILOT-1-ERROR-CATALOG.md` | коды ошибок API |
| `PILOT-1-CSV-IMPORT.md` | импорт справочников |
| `PILOT-1-PERFORMANCE-PLAN.md` | нагрузочное тестирование |
| `PILOT-1-DEVELOPMENT-PLAN.md` | план работ |
| `PILOT-1-CODEBASE-LAYOUT.md` | структура кодовой базы |
| `api/openapi.yaml` | исполнимый REST-контракт |

## Документы целевой архитектуры

### Входят в Pilot 1

`00-PROJECT-VISION`, `01-SCOPE`, `02-GLOSSARY`, `03-ARCHITECTURE-OVERVIEW`, `04-DOMAIN-MODEL`, `05-CONTEXT-MAP`, `06-SOURCE-OF-TRUTH`, `07-DATABASE-ARCHITECTURE`, `08-MULTITENANCY`, `09-SECURITY-ARCHITECTURE`, `10-PERMISSIONS`, `11-ENTITY-ENGINE`, `12-EVENT-ENGINE`, `14-API-ARCHITECTURE`, `16-FILES-MEDIA`, `17-NOTIFICATIONS`, `18-SEARCH`, `21-COMMERCE`, `22-CRM`, `24-INVENTORY`, `29-FINANCE`, `30-TASKS-PROJECTS`, `36-FRONTEND-ARCHITECTURE`, `37-DESIGN-SYSTEM`, `BRANDING-ARCHITECTURE`, `38-BACKGROUND-JOBS`, `39-CACHE`, `40-OBSERVABILITY`, `41-BACKUP-RECOVERY`, `42-DEPLOYMENT`, `43-TESTING-STRATEGY`, `46-NON-FUNCTIONAL-REQUIREMENTS`, `47-MVP`, `48-ROADMAP`, `50-ADR-INDEX`.

Уровень: **Normative Target Architecture**, `Pilot 1: Included`.

### Обязательны, но отложены за пределы Pilot 1

| Группа | Документы |
|---|---|
| Платформенные механизмы | `13-AUTOMATION-ENGINE`, `15-INTEGRATION-ARCHITECTURE`, `34-MODULE-SYSTEM`, `44-UPDATE-ARCHITECTURE`, `45-LICENSING`, `51-CONFIGURATION-ENGINE`, `52-FIELD-TYPES-REFERENCE`, `53-ENTITLEMENT-ENGINE`, `54-MODULE-LIFECYCLE`, `55-MODULE-MONETIZATION`, `56-MODULE-CATALOG-UI`, `35-MARKETPLACE` |
| Контент и витрины | `19-CMS`, `20-PAGE-BUILDER` |
| Бизнес-модули | `23-CRM-BUILDER`, `25-PROCUREMENT`, `26-PRODUCTION`, `27-POS`, `28-DELIVERY`, `31-MARKETING`, `32-COMMUNICATIONS`, `33-ANALYTICS` |
| ИИ и агенты | `100-AI-GATEWAY`, `101-AI-AGENT-FRAMEWORK`, `102-AI-BUSINESS-TEAM` |
| CRM-слои и модули (ADR-017) | `103-APPROVAL-ENGINE`, `104-CUSTOMER-360`, `105-UNIFIED-INBOX`, `106-SERVICE-DESK`, `107-ENTITY-MODULE-BUILDER`, `108-SALES-INTELLIGENCE` |
| Клиенты и синхронизация | `57-DESKTOP-ARCHITECTURE`, `58-MOBILE-ARCHITECTURE`, `59-SYNC-ENGINE`, `60-COMPUTE-JOB-ROUTING`, `64-DEVICE-MANAGEMENT`, `65-OFFLINE-ARCHITECTURE` |
| Документы и распознавание | `61-DOCUMENT-INTELLIGENCE`, `62-DOCUMENT-INBOX`, `63-OCR-DOCUMENT-RECOGNITION` |
| Совместная работа | `67-BUSINESS-MESSENGER`, `68-BUSINESS-DRIVE`, `69-BUSINESS-CALENDAR`, `70-BUSINESS-MAIL`, `71-KNOWLEDGE-BASE` |
| Банки и налоги | `72-BANKING-INTEGRATION`, `73-PAYMENT-RECONCILIATION`, `74-BUSINESS-CARDS`, `75-TAX-ACCOUNTING-ARCHITECTURE`, `76-ACCOUNTING-EXCHANGE`, `77-TAX-ENGINE`, `78-TAX-PACKS`, `79-TAX-RULE-VERSIONING`, `80-TAX-REGISTERS` |
| Доступ и учёт времени | `81-ACCESS-CONTROL`, `82-TIME-ATTENDANCE`, `83-WORK-TIME-ENGINE`, `84-ACCESS-DEVICE-CONNECTORS`, `85-BIOMETRIC-DATA-SECURITY` |
| Local Node | `86`–`92` |
| Развёртывание сервера | `93`–`98` |

Уровень: **Normative Target Architecture**, `Pilot 1: Deferred`.

Документы `93`–`98` описывают развёртывание, которое частично применяется уже в Pilot 1 (SaaS на одной из поддерживаемых ОС). Отложены варианты on-premise, All-in-One и распределённый кластер.

### Reference и Historical

| Документ | Уровень | Почему |
|---|---|---|
| `66-COMPETITOR-FEATURE-GAP-ANALYSIS` | Reference | анализ рынка; требований не создаёт |
| `REVIEW-FINDINGS-2026-08-31` | Reference | обзор контрактов Pilot 1; открытые решения, требований не создаёт |
| `KRONA-000-DEVELOPMENT-KICKOFF` | Reference | sequencing-план старта разработки; сводит KRONA-серию с PILOT-1-планом |
| `krona/*` | Reference | авторские постановки разработки (KRONA-001…004, Color System); реализационные ориентиры, не нормативные |
| `proposals/*` | Reference | заготовки решений и backlog функций; нормативными не являются до принятия |
| `49-OPEN-QUESTIONS` | Historical | все вопросы имеют финальный статус; сохранён контекст постановки |

## ADR

`docs/adr/ADR-001`…`ADR-018` — **Normative Target Architecture**. ADR фиксируют технические решения и действуют независимо от того, в каком выпуске реализуется затронутая функция.

ADR-009…ADR-013, ADR-015, ADR-016 и ADR-017 (Entitlement, Tauri, Flutter, Document Intelligence, Sync, Hardware Framework, AI Gateway/BYOAI, CRM-слои) относятся к подсистемам со статусом `Pilot 1: Deferred`. ADR-014 задаёт включённый design baseline. Принятый ADR **не** включает отложенную подсистему в первую поставку: объём определяется мастер-спецификацией.

## ERD

`docs/erd/01`–`13` — **Reference**. Они иллюстрируют доменные модели целевой платформы. Нормативная модель первой поставки — `pilot1/PILOT-1-ERD.md`.

Нумерация не сплошная: файлов `06` и `07` не существует. Пропуск исторический, утраченных документов за ним нет.

## Правило для разработчика

Если требование найдено только в документе целевой архитектуры и отсутствует в мастер-спецификации части B и `REQUIREMENTS-COVERAGE.md` — оно **не реализуется в Pilot 1**, но и **не отменяется**. Такое требование ждёт своей очереди по roadmap.

Если два нормативных документа дают разные ответы, действует порядок приоритетов из корневого `README.md`.
