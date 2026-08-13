# Requirements Coverage — Pilot 1

**Версия:** 2.1  
**Дата:** 2026-08-13

Документ связывает пользовательскую потребность, архитектурный модуль, API и обязательную проверку.

Статусы: `Contracted` — контракт (OpenAPI, схема, матрица) существует и требование готово к декомпозиции; `Specified` — требование описано, но проверяется процессом, а не отдельным контрактом; `Contract needed` — контракта ещё нет.

| Requirement | Содержание | Flow | Модуль-владелец | API/контракт | Обязательная проверка | Статус |
|---|---|---|---|---|---|---|
| REQ-CORE-001 | Создание tenant и первого администратора | Setup | Core | `POST /api/v1/tenants`, `/users` | E2E setup + isolation | Contracted |
| REQ-CORE-002 | RBAC для пяти пилотных ролей | BF-01/02 | Permissions | `docs/pilot1/PILOT-1-RBAC-MATRIX.md` | negative authorization matrix | Contracted |
| REQ-CORE-003 | Audit критических операций | BF-01/02 | Audit | `GET /api/v1/audit-log` | before/after + actor + tenant | Contracted |
| REQ-CRM-001 | CRUD Contact/Company без дубля по tenant | BF-01 | CRM | `/api/v1/contacts`, `/companies` | duplicate and tenant tests | Contracted |
| REQ-CRM-002 | Deal и переходы стадий | BF-01 | CRM | `/api/v1/deals`, `/deals/{id}/transition` | state-transition tests | Contracted |
| REQ-CRM-003 | Task/note для сделки | BF-01 | Tasks | `/api/v1/tasks` | authorization + lifecycle | Contracted |
| REQ-ORD-001 | Создание Order из Won Deal | BF-01 | Commerce | `POST /api/v1/orders` с `deal_id` | traceability E2E | Contracted |
| REQ-ORD-002 | Snapshot цены и описания OrderItem | BF-01/02 | Commerce | схема `OrderItem`, инвариант REF-03 | product-change regression | Contracted |
| REQ-ORD-003 | Управляемая машина состояний Order | BF-02 | Commerce | `docs/pilot1/PILOT-1-STATE-MACHINES.md` | valid/invalid transitions | Contracted |
| REQ-INV-001 | Приёмка создаёт Stock Ledger entry | BF-02 | Inventory | `POST /api/v1/goods-receipts` | ledger reconciliation | Contracted |
| REQ-INV-002 | Confirm Order создаёт резерв в Reservation Ledger | BF-02 | Inventory | `POST /api/v1/orders/{id}/confirm` | concurrency + shortage | Contracted |
| REQ-INV-003 | Shipment списывает резерв и остаток | BF-02 | Inventory | `POST /api/v1/shipments` | double-submit idempotency | Contracted |
| REQ-INV-004 | Отмена и возврат выполняются проводкой | BF-02 | Inventory | `/orders/{id}/cancel`, `/returns` | compensation tests | Contracted |
| REQ-FIN-001 | Регистрация оплаты создаёт Finance Ledger entry | BF-02 | Finance | `POST /api/v1/payments` | duplicate webhook/idempotency | Contracted |
| REQ-FIN-002 | Cash Flow воспроизводим из ledger | BF-02 | Finance | `GET /api/v1/reports/cash-flow` | reconciliation test | Contracted |
| REQ-API-001 | Все Pilot 1 операции доступны в REST v1 | BF-01/02 | API | `api/openapi.yaml` | contract test | Contracted |
| REQ-IMP-001 | CSV import Contacts/Products с preview | Setup | Import | `/api/v1/import-jobs`, `docs/pilot1/PILOT-1-CSV-IMPORT.md` | partial failure/report | Contracted |
| REQ-NFR-001 | Tenant isolation на app и RLS уровнях | All | Core/DB | инварианты TEN-01…TEN-04 | automated cross-tenant suite | Contracted |
| REQ-NFR-002 | Pilot performance profile | All | Platform | `docs/pilot1/PILOT-1-PERFORMANCE-PLAN.md` | p50/p95/error rate | Contracted |
| REQ-NFR-003 | Backup/restore rehearsal | All | Operations | runbook `docs/41-BACKUP-RECOVERY.md` | restore evidence | Specified |
| REQ-UI-001 | Pilot UI использует Light Green/Gold/Graphite/Beige semantic theme | All | Design System | `docs/37-DESIGN-SYSTEM.md`, ADR-014 | token contrast + visual regression | Specified |
| REQ-UI-002 | Компоненты не используют raw colours вне theme definitions | All | Design System | semantic token contract | lint + code review | Specified |

> `Contracted` означает готовность технического контракта, а не подтверждение сценария пользователями. Продуктовая валидация BF-01/BF-02 с design partners остаётся открытым блокером BL-001.
## Definition of Ready для реализации требования

- определён владелец домена;
- описаны happy path, ошибки и права;
- определены входные/выходные поля;
- определена идемпотентность и транзакционная граница;
- согласован API/schema contract;
- есть тестовые примеры и acceptance criteria;
- нет нерешённого Critical decision.

## Definition of Done

- код, миграция и OpenAPI обновлены;
- unit/integration/contract тесты проходят;
- проверены tenant isolation и audit, если применимо;
- добавлена наблюдаемость без PII/секретов;
- документация и эта матрица обновлены;
- функциональность показана на сквозном сценарии.
