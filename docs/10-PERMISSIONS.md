# Система управления доступом и правами (Permissions Engine)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

Данный документ описывает архитектуру и реализацию подсистемы управления правами доступа (Permissions Engine) для Business Platform. Система обеспечивает гранулярный, гибкий и высокопроизводительный контроль доступа в условиях многоарендности (Multi-tenant) и модульного монолита.

## Философия модели управления доступом

Система базируется на гибридной модели **RBAC + ABAC** (Role-Based Access Control + Attribute-Based Access Control):
1. **RBAC** предоставляет базовую структуру ролей для быстрого онбординга пользователей и стандартизации бизнес-процессов.
2. **ABAC** (через Policy System) добавляет гибкость, позволяя вычислять права динамически на основе атрибутов субъекта, объекта, контекста и окружения.

## Иерархия прав (Permission Hierarchy)

Контроль доступа вычисляется многоуровнево, от самых широких политик к самым узким. Итоговое разрешение (resolve) формируется в следующем порядке:

1. **System level (Superadmin)** — глобальные администраторы платформы, полный доступ ко всем tenant-ам.
2. **Tenant level (Org Admin)** — администраторы конкретной организации, полный доступ в рамках tenant.
3. **Module level** — администраторы конкретных бизнес-модулей (CRM Admin, Finance Manager).
4. **Role level (Custom roles)** — базовые права, назначаемые через пользовательские и системные роли.
5. **Individual user permissions (Overrides)** — точечные переопределения прав для конкретного пользователя.
6. **Entity-level permissions** — права на конкретный тип сущности (например, доступ к `Lead`).
7. **Field-level permissions** — права на чтение/запись конкретных полей (например, скрытие поля `revenue`).
8. **Record-level permissions** — права на уровне отдельных записей (ABAC), основанные на `owner_id`, `department_id` или `team_id`.

## Система ролей (Role System)

### Встроенные роли (Built-in roles)
Каждый tenant по умолчанию получает базовый набор неизменяемых ролей:
* **Super Admin**: Глобальный администратор SaaS-платформы (вне контекста tenant).
* **Org Admin**: Полный доступ ко всем настройкам, пользователям и данным внутри своего tenant.
* **Manager**: Расширенный доступ к управлению командой и отчетам.
* **Employee**: Базовый доступ для работы со своими записями.
* **Guest**: Ограниченный доступ на чтение для внешних пользователей (клиентов, подрядчиков).

### Роли Pilot 1

Мастер-спецификация определяет пять прикладных ролей пилота. Они поставляются как предустановленные роли поверх базовых:

| Роль Pilot 1 | Базируется на | Ключевое ограничение |
|---|---|---|
| Owner/Admin | Org Admin | без ограничений внутри tenant |
| Sales Manager | Manager | CRM и Orders; не управляет ролями и системными настройками |
| Warehouse Manager | Manager | Inventory; не изменяет оплаты и финансовые счета |
| Finance Manager | Manager | Payments и Finance Ledger; не изменяет складские движения |
| Auditor/Read-only | Employee | только чтение, включая audit trail; любые операции записи запрещены |

Нормативная матрица «роль × ресурс × действие × data scope» — `pilot1/PILOT-1-RBAC-MATRIX.md`. Она является источником истины для REQ-CORE-002 и закрывает блокер BL-003.

### Пользовательские роли (Custom roles)
Пользователи с правами `Org Admin` могут создавать неограниченное количество `Custom roles`. 
Поддерживается:
* **Role inheritance**: Роль может наследовать права другой роли и расширять их.
* **Role assignment**: Роли могут назначаться глобально (на весь tenant), на конкретный модуль (например, роль только для модуля CRM) или временно (Time-based assignment).

## Типы прав (Permission Types)

1. **Action permissions**:
   * `create`, `read`, `update`, `delete`, `export`, `import`, `share`
2. **Module permissions**:
   * Доступ к самому модулю (`crm.access`, `finance.access`).
   * Доступ к подсистемам модуля (`crm.reports.view`).
3. **Field permissions**:
   * Для каждого поля: `read`, `write`, `hidden`.
4. **Record scope (Область видимости)**:
   * `none`: нет доступа.
   * `own`: только записи, где `owner_id === user.id`.
   * `team`: записи, принадлежащие команде пользователя.
   * `department`: записи, принадлежащие департаменту пользователя.
   * `all`: все записи в tenant.
5. **Ownership**:
   * Возможность передавать владение записью другому пользователю или команде.

## Система политик (Policy System)

Политика (Policy) — это именованный набор правил доступа.

* **Condition-based**: Условия в формате JSON. Пример: `if (user.department == record.department) THEN allow`.
* **Time-based**: Временный доступ. Пример: выдача прав `contractor_role` с `expires_at = 2025-01-01`.
* **IP-based restrictions**: Политика разрешает доступ к модулю только с определенных IP-адресов.
* **API scope restrictions**: Ограничение доступа для API клиентов (Personal Access Tokens, OAuth scopes).

## Реализация (Implementation)

### Permission Resolution Algorithm
Алгоритм вычисления итогового доступа использует каскадный метод. По умолчанию всё запрещено (Default Deny).
1. Инициализируется контекст: пользователь, роли, проверяемая сущность, контекстные переменные.
2. Проверяется наличие явных запретов (Deny). Если есть запрет — доступ закрыт.
3. Проверяются разрешения уровня пользователя (Overrides).
4. Проверяются политики (Policies) ролей пользователя.
5. Специфичное правило всегда переопределяет более общее.

### Кэширование (Caching)
Вычисление прав — затратная операция. 
* Результаты (Compiled Policies) кэшируются в Redis по ключу `permissions:{tenant_id}:{user_id}`.
* Инвалидация кэша происходит при любом изменении ролей пользователя, назначении новых политик или изменении структуры организационного дерева.

### Защита на всех слоях (Defense-in-depth)
1. **Frontend guards**: Скрытие кнопок, роутов и компонентов UI на базе ролей (UX).
2. **API middleware**: Interceptor в Node.js для проверки `Action permissions` и `Module permissions` до вызова бизнес-логики.
3. **Database-level RLS (Row Level Security)**: Применение политик RLS в PostgreSQL с использованием `current_setting('app.tenant_id')` и `app.user_id` для предотвращения утечки данных даже при уязвимостях в коде приложения.

## Практические примеры (Practical examples)

* **Sales Manager**: Права `read/write` на свои сделки, `read` на сделки команды, полный запрет доступа к модулю `Finance`.
* **Department Head**: Права `all` на все записи своего департамента, `read` на записи других департаментов.
* **Warehouse Staff**: Полный доступ к модулю `Inventory`, полный запрет на модуль `CRM`.
* **Accountant**: Полный доступ к модулю `Finance`, права `read-only` в модуле `CRM` только для сущности `Payment`.
* **External API client**: Токен выпущен со scope `orders:read`, имеет доступ только к `GET /api/v1/orders`.
* **Auditor/Read-only**: Права `read` со scope `all` на CRM, Orders, Inventory и Finance; ни одного `create/update/delete`; доступ к `GET /api/v1/audit-log`.

## Модель данных прав (Permission Data Model)

Ключевые таблицы в PostgreSQL:

* `roles` (id, tenant_id, name, description, is_system, parent_role_id)
* `permissions` (id, resource, action, scope, conditions, is_system)
* `role_permissions` (role_id, permission_id)
* `user_roles` (user_id, role_id, tenant_id, expires_at)
* `entity_permissions` (id, tenant_id, entity_type_id, role_id, action, scope)
* `field_permissions` (id, tenant_id, field_definition_id, role_id, mode_read, mode_write)
* `policies` (id, tenant_id, name, conditions_json, priority)

## Диаграммы

### Permission Resolution Flow (Алгоритм проверки прав)

```mermaid
flowchart TD
    Start([Request Access: User, Action, Resource]) --> IsSuperAdmin{Is SuperAdmin?}
    IsSuperAdmin -- Yes --> Allow([ALLOW])
    IsSuperAdmin -- No --> CheckTenant{Is Org Admin?}
    
    CheckTenant -- Yes --> Allow
    CheckTenant -- No --> LoadCache[Load Permissions from Redis]
    
    LoadCache --> CheckDeny{Explicit Deny?}
    CheckDeny -- Yes --> Deny([DENY])
    CheckDeny -- No --> CheckUserOverride{User Override?}
    
    CheckUserOverride -- Yes --> ResolveOverride{Override Allow?}
    ResolveOverride -- Yes --> Allow
    ResolveOverride -- No --> Deny
    
    CheckUserOverride -- No --> CheckRoles[Evaluate Role Policies & Scopes]
    
    CheckRoles --> RecordScope{Check Record Scope}
    RecordScope -- "all" --> Allow
    RecordScope -- "department" --> CheckDept{Same Dept?}
    CheckDept -- Yes --> Allow
    CheckDept -- No --> Deny
    
    RecordScope -- "team" --> CheckTeam{Same Team?}
    CheckTeam -- Yes --> Allow
    CheckTeam -- No --> Deny
    
    RecordScope -- "own" --> CheckOwner{Is Owner?}
    CheckOwner -- Yes --> Allow
    CheckOwner -- No --> Deny
    
    RecordScope -- "none" --> Deny
```

### Иерархия ролей (Role Hierarchy)

```mermaid
classDiagram
    class SystemRole {
        <<Super Admin>>
        Global System Access
        Cross-tenant visibility
    }
    class OrgAdmin {
        <<Tenant Admin>>
        Full Tenant Access
        Billing, User Management
    }
    class Manager {
        Team Management
        Reporting Access
    }
    class Employee {
        Self Records Access
        Basic usage
    }
    class Guest {
        Read Only (Scoped)
    }
    class CustomRole {
        Inherited or specific attributes
    }

    OrgAdmin <|-- SystemRole
    Manager <|-- OrgAdmin
    Employee <|-- Manager
    Guest <|-- Employee
    
    Manager <|-- CustomRole : Inherits from Manager
    Employee <|-- CustomRole : Inherits from Employee
```

Стрелка `A <|-- B` читается как «B наследует права A». Направление именно такое: `Guest` — минимальный набор прав, `Employee` расширяет его, `Manager` расширяет `Employee`, и так далее до `Super Admin`. Обратное направление означало бы, что внешний гость получает права сотрудника.
