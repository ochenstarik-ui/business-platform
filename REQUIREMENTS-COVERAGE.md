# Requirements Coverage — Pilot 1

**Версия:** 2.0  
**Дата:** 2026-08-13

Документ связывает пользовательскую потребность, архитектурный модуль, API и обязательную проверку. Статус `Specified` означает, что требование готово к декомпозиции; статус `Contract needed` требует OpenAPI/schema до реализации.

| Requirement | Содержание | Flow | Модуль-владелец | API/контракт | Обязательная проверка | Статус |
|---|---|---|---|---|---|---|
| REQ-CORE-001 | Создание tenant и первого администратора | Setup | Core | `/v1/tenants`, `/v1/users` | E2E setup + isolation | Contract needed |
| REQ-CORE-002 | RBAC для пяти пилотных ролей | BF-01/02 | Permissions | roles/assignments | negative authorization matrix | Specified |
| REQ-CORE-003 | Audit критических операций | BF-01/02 | Audit | audit read API | before/after + actor + tenant | Specified |
| REQ-CRM-001 | CRUD Contact/Company без дубля по tenant | BF-01 | CRM | `/v1/contacts`, `/v1/companies` | duplicate and tenant tests | Contract needed |
| REQ-CRM-002 | Deal и переходы стадий | BF-01 | CRM | `/v1/deals` | state-transition tests | Contract needed |
| REQ-CRM-003 | Task/note для сделки | BF-01 | Tasks | `/v1/tasks`, notes | authorization + lifecycle | Contract needed |
| REQ-ORD-001 | Создание Order из Won Deal | BF-01 | Commerce | `/v1/orders` | traceability E2E | Contract needed |
| REQ-ORD-002 | Snapshot цены и описания OrderItem | BF-01/02 | Commerce | order schema | product-change regression | Specified |
| REQ-ORD-003 | Управляемая машина состояний Order | BF-02 | Commerce | order commands | valid/invalid transitions | Contract needed |
| REQ-INV-001 | Приёмка создаёт Stock Ledger entry | BF-02 | Inventory | receipts | ledger reconciliation | Contract needed |
| REQ-INV-002 | Confirm Order создаёт резерв | BF-02 | Inventory | reservations | concurrency + shortage | Contract needed |
| REQ-INV-003 | Shipment списывает резерв | BF-02 | Inventory | shipments | double-submit idempotency | Contract needed |
| REQ-INV-004 | Отмена/возврат выполняются проводкой | BF-02 | Inventory | release/returns | compensation tests | Specified |
| REQ-FIN-001 | Регистрация оплаты создаёт Finance Ledger entry | BF-02 | Finance | payments | duplicate webhook/idempotency | Contract needed |
| REQ-FIN-002 | Cash Flow воспроизводим из ledger | BF-02 | Finance | cash-flow report | reconciliation test | Specified |
| REQ-API-001 | Все Pilot 1 операции доступны в REST v1 | BF-01/02 | API | OpenAPI 3.1 | contract test | Contract needed |
| REQ-IMP-001 | CSV import Contacts/Products с preview | Setup | Import | import jobs | partial failure/report | Contract needed |
| REQ-NFR-001 | Tenant isolation на app и RLS уровнях | All | Core/DB | DB policies | automated cross-tenant suite | Specified |
| REQ-NFR-002 | Pilot performance profile | All | Platform | k6 scenario | p50/p95/error rate | Specified |
| REQ-NFR-003 | Backup/restore rehearsal | All | Operations | runbook | restore evidence | Specified |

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
