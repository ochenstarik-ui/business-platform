# Entity / Module Builder и AI Module Builder

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

Entity / Module Builder — возможность пользователя создавать **полностью новые сущности и модули**, а не только кастомные поля существующих. Это следующий уровень над Custom Fields (Sugar Studio). Введён `adr/ADR-017-crm-platform-layers.md`. Строится на существующих механизмах: Entity Engine (`11-ENTITY-ENGINE`), Configuration Engine (`51-CONFIGURATION-ENGINE`), Module System (`34-MODULE-SYSTEM`).

## 1. Что уже есть и что добавляется

Кастомные поля, layout/form editor, JSONB-модель расширяемых данных — уже заложены. Расширение: создать новую бизнес-сущность целиком.

Примеры вертикалей:

```text
Автосервис → Автомобиль (VIN, марка, модель, год, пробег, владелец→Клиент, заказ-наряды, история ремонтов)
Недвижимость → Объект · Ветеринария → Животное · Гостиница → Номер · Логистика → ТС · Производство → Партия
```

## 2. Определение сущности

```text
Entity
├── Name
├── Fields
├── Relations
├── Permissions
├── Forms · List View · Filters · Search
├── Audit
├── Workflow Triggers
└── AI Context
```

При создании сущности платформа автоматически поднимает: storage-модель (в рамках Entity Engine, без ручных миграций пользователем), API, RBAC, audit, формы, списки, фильтры, поиск, relationships, event-модель, import/export, AI schema/context, историю. Новая сущность — гражданин первого класса общих слоёв (Timeline, Automation, Approval, Inbox).

## 3. AI Module Builder

Пользователь описывает модуль текстом; агент формирует draft, человек подтверждает:

```text
Запрос: «Модуль для автосервиса: автомобили клиентов, VIN, марка, модель, год, двигатель, пробег, владелец, история ремонтов.»

Draft:  Entity Vehicle { vin, brand, model, year, engine, mileage, owner_id }
        Relations: Vehicle → Contact, Vehicle → WorkOrder, Vehicle → Invoice
```

- Генерация — это **предложение** (`101-AI-AGENT-FRAMEWORK`); создание модуля выполняется доменной командой после подтверждения человеком, а не прямой записью в схему.
- Guardian/Approval применяются к операции создания модуля (изменение схемы — чувствительное действие).

## 4. Инварианты

- Пользовательская сущность подчиняется тем же tenant isolation/RLS/permissions, что и встроенные (`08-MULTITENANCY`, `10-PERMISSIONS`).
- Границы модуля соблюдаются: сущность владеет своими данными, публикует и потребляет события (`34-MODULE-SYSTEM`).
- Изменения схемы фиксируются в Schema Audit Log.

## 5. Ключевые решения

1. Builder создаёт новые сущности/модули на Entity/Configuration/Module Engine, а не отдельной подсистемой.
2. Новая сущность автоматически получает API, RBAC, audit, события, поиск и подключается к общим слоям.
3. AI Module Builder генерирует draft; создание — доменной командой с подтверждением человека, под Guardian/Approval.

Связанные документы: `ADR-017`, `11-ENTITY-ENGINE.md`, `51-CONFIGURATION-ENGINE.md`, `34-MODULE-SYSTEM.md`, `101-AI-AGENT-FRAMEWORK.md`, `103-APPROVAL-ENGINE.md`.
