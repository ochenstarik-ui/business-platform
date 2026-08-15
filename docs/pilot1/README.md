# Нормативные артефакты Pilot 1

Каталог содержит контракты обязательного объёма первой поставки. Документы в `docs/` описывают целевую платформу; при расхождении с ними действуют файлы этого каталога.

| Документ | Что определяет | Закрывает |
|---|---|---|
| [PILOT-1-ERD.md](PILOT-1-ERD.md) | модель данных, регистры, транзакционные границы, ограничения БД | discovery-результат №4 |
| [PILOT-1-STATE-MACHINES.md](PILOT-1-STATE-MACHINES.md) | состояния и переходы Order, Payment, Reservation, Shipment, Return | REQ-ORD-003, discovery-результат №3 |
| [PILOT-1-RBAC-MATRIX.md](PILOT-1-RBAC-MATRIX.md) | роли, права, data scopes, scopes токенов | REQ-CORE-002, BL-003 |
| [PILOT-1-INVARIANTS.md](PILOT-1-INVARIANTS.md) | инварианты склада, финансов, изоляции, идемпотентности | AC-002…AC-005 |
| [PILOT-1-DOMAIN-EVENTS.md](PILOT-1-DOMAIN-EVENTS.md) | каталог доменных событий и конверт | REQ-NFR-001, EVT-* |
| [PILOT-1-ERROR-CATALOG.md](PILOT-1-ERROR-CATALOG.md) | коды ошибок API как часть публичного контракта | REQ-API-001 |
| [PILOT-1-CSV-IMPORT.md](PILOT-1-CSV-IMPORT.md) | формат, валидация и дедупликация импорта | REQ-IMP-001 |
| [PILOT-1-PERFORMANCE-PLAN.md](PILOT-1-PERFORMANCE-PLAN.md) | dataset, сценарии k6, порядок прогона | REQ-NFR-002, BL-004, AC-008 |
| [PILOT-1-DEVELOPMENT-PLAN.md](PILOT-1-DEVELOPMENT-PLAN.md) | этапы, задачи с ID и зависимостями, критический путь, риски, метрики | декомпозиция `99-PILOT-1-DELIVERY-PLAN.md` |
| [PILOT-1-CODEBASE-LAYOUT.md](PILOT-1-CODEBASE-LAYOUT.md) | структура монорепо, границы модулей, транзакции, миграции, окружение | ADR-007 |
| [PILOT-1-AGENT-OPERATING-MODEL.md](PILOT-1-AGENT-OPERATING-MODEL.md) | роли агентов, параллельная раздача задач, приёмка, слияния | `agents/roster.yaml` |

Исполнимый контракт API — [`../../api/openapi.yaml`](../../api/openapi.yaml).

## Порядок чтения перед реализацией

1. `../../BUSINESS-PLATFORM-SPECIFICATION.md` — что вообще входит в пилот.
2. `PILOT-1-ERD.md` — на каких данных это работает.
3. `PILOT-1-STATE-MACHINES.md` — как меняется состояние.
4. `PILOT-1-INVARIANTS.md` — что обязано оставаться истинным.
5. `../../api/openapi.yaml` — как это вызывается снаружи.
6. `PILOT-1-RBAC-MATRIX.md` — кому это разрешено.
7. `PILOT-1-CODEBASE-LAYOUT.md` — где это лежит в коде.
8. `PILOT-1-DEVELOPMENT-PLAN.md` — в каком порядке это делается.

## Что эти документы не заменяют

Они не заменяют discovery: сценарии BF-01/BF-02 всё ещё должны быть подтверждены реальными пилотными компаниями (блокер BL-001), а сроки — пересчитаны после формирования команды. Наличие контрактов снимает техническую неопределённость, но не продуктовую.
