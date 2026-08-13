# Модульная Система (Module System)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## Что такое модуль?

В контексте Business Platform, **модуль** — это самодостаточный пакет функциональности, имеющий четко очерченные границы. Архитектура строится по принципу "модульного монолита" (modular monolith). Модуль инкапсулирует в себе бизнес-логику, структуру данных, API-маршруты, сервисы и UI-компоненты, относящиеся к определенному домену.

Платформа разделяет модули на:
- **Built-in modules (Встроенные/Системные):** Поставляются вместе с ядром платформы, обеспечивают базовый функционал.
- **Extension modules (Модули расширения):** Разрабатываются партнерами или сообществом, устанавливаются опционально через Маркетплейс.

## Границы Модуля (Module Boundaries)

Жесткое соблюдение границ — ключевой принцип архитектуры платформы.
- Каждый модуль **единолично владеет** своими сущностями (базой данных / таблицами).
- Модуль имеет собственные сервисы и контроллеры.
- Модуль изолированно определяет свои API маршруты.
- Модуль публикует события и подписывается на события других модулей.

## Манифест Модуля (module.json)

Каждый модуль описывается файлом `module.json`, который содержит метаданные для системы инициализации:

```json
{
  "id": "com.businessplatform.crm",
  "name": "CRM",
  "version": "1.0.0",
  "min_platform_version": "1.0.0",
  "dependencies": ["com.businessplatform.core", "com.businessplatform.contacts"],
  "permissions": ["crm:read", "crm:write"],
  "entities": ["Lead", "Deal", "Pipeline"],
  "events_emitted": ["lead.created", "deal.stage_changed"],
  "events_consumed": ["contact.created", "order.paid"],
  "routes": ["/crm"],
  "api_prefix": "/api/v1/crm",
  "ui_extensions": [{
    "slot": "contact.detail.sidebar",
    "component": "CrmContactSidebar"
  }]
}
```

## Жизненный Цикл Модуля (Lifecycle)

Управление модулями осуществляется через четко определенный конечный автомат состояний:

1. **Install (Установка):** Выполняются миграции базы данных, заполняются начальные (seed) данные, регистрируются системные события и права доступа.
2. **Enable (Включение):** Модуль становится активным. Активируются API маршруты, UI-расширения внедряются в интерфейс платформы, включаются обработчики событий.
3. **Disable (Отключение):** Модуль временно деактивируется. Маршруты закрываются (возвращают 404/503), UI-элементы скрываются, фоновые задачи останавливаются. **Данные в базе сохраняются.**
4. **Uninstall (Удаление):** Процесс полного удаления. Запускаются "down"-миграции, очищаются таблицы, удаляются все связанные данные. Требует явного подтверждения администратора.

## Module SDK

Для унификации разработки встроенных и сторонних модулей предоставляется **Module SDK**.

- **BaseModule:** Базовый абстрактный класс, который наследует каждый модуль для реализации хуков жизненного цикла (`onInstall`, `onEnable`, и т.д.).
- **Service Registration:** IoC/DI контейнер для регистрации провайдеров и сервисов.
- **Event Subscription API:** Типизированный API для подписки на события через Event Bus.
- **UI Extension Registration:** Интерфейс внедрения микрофронтенд-компонентов в слоты платформы.
- **Migration API:** Инструментарий для управления схемой БД.
- **Settings Registration:** Декларативное описание настроек модуля для автоматической генерации UI конфигурации.

## UI Extension Slots (Слоты расширения интерфейса)

Модули не модифицируют код основного фронтенда напрямую. Вместо этого они регистрируют компоненты в предопределенных "слотах" (slots):

- **Navigation:** Добавление пунктов в главное и боковое меню.
- **Dashboard:** Регистрация виджетов на главном экране аналитики.
- **Entity detail:** Добавление сайдбаров, дополнительных вкладок (tabs) или кнопок действий в карточки сущностей (например, вкладка "Заказы" в карточке Клиента).
- **Entity list:** Добавление колонок в таблицы, новых фильтров и массовых действий (bulk actions).
- **Settings:** Добавление новых разделов в глобальные настройки платформы.
- **Global:** Инъекция глобальных компонентов (модальные окна, команды для палитры Cmd+K).

## Изоляция Модулей (Module Isolation)

- **Запрет прямого импорта:** Модули **не могут** напрямую импортировать сервисы или репозитории из других модулей (например, `import { OrderService } from '../orders'`). Взаимодействие происходит исключительно через публичные интерфейсы (Public API), предоставляемые модулем, или через Event Bus.
- **Cross-module communication:** Выполняется асинхронно через шину событий (Event-driven).
- **Shared Types:** Общие типы и интерфейсы выносятся в специальный пакет `@businessplatform/core`, от которого зависят все модули.

## Управление Зависимостями (Dependency Management)

- **SemVer:** Используется семантическое версионирование (Semantic Versioning) для всех модулей.
- **Resolution:** Перед установкой модуля платформа проверяет и резолвит (resolve) все зависимости из массива `dependencies` в манифесте.
- **Circular dependencies:** Ядро платформы строго детектирует и блокирует циклические зависимости между модулями.
- **Матрица совместимости:** Проверяется совместимость версий модулей с версией ядра платформы (`min_platform_version`).

## Встроенные Модули Ядра (Built-in Core Modules)

Базовый набор модулей, формирующих фундамент Business Platform:

- **Core Module:** Управление тенантами, пользователями, ролями, правами доступа (RBAC), глобальные настройки.
- **Contacts (CRM Base):** Централизованное управление физическими и юридическими лицами (Контрагенты).
- **Catalog (Products):** Единый каталог товаров, услуг, категорий, прайс-листы.
- **Orders:** Управление жизненным циклом заказов клиента (Order Management).
- **Inventory:** Многоскладской учет, остатки, движения товаров (поступления, списания).
- **Finance:** Платежи, счета (Invoices), учет расходов/доходов, кассы.
- **Integrations:** Ядро вебхуков и управления коннекторами (см. Integration Architecture).

## Руководство для сторонних разработчиков (Extension Modules)

1. Используйте предоставленный Module SDK, не обращайтесь к базе данных напрямую в обход API.
2. При добавлении сущностей всегда префиксируйте их таблицы именем модуля (например, `plugin_loyalty_cards`).
3. Придерживайтесь дизайн-системы платформы (React Components) при разработке UI-расширений.
4. Ограничивайте запрашиваемые permissions (права доступа) только необходимым минимумом.

## Архитектура: Зависимости Модулей (Mermaid)

```mermaid
graph TD
    subgraph "Base Layer"
        Core[Core Module]
    end
    
    subgraph "Domain Layer"
        Contacts[Contacts Module]
        Catalog[Catalog Module]
    end
    
    subgraph "Feature Layer"
        Orders[Orders Module]
        Inventory[Inventory Module]
        Finance[Finance Module]
        CRM[CRM / Deals Module]
    end
    
    subgraph "Extension Layer"
        Loyalty[Loyalty Plugin]
        Support[Helpdesk Plugin]
    end

    Contacts --> Core
    Catalog --> Core
    
    Orders --> Contacts
    Orders --> Catalog
    
    Inventory --> Catalog
    
    Finance --> Orders
    Finance --> Contacts
    
    CRM --> Contacts
    
    Loyalty --> Contacts
    Loyalty --> Orders
    
    Support --> Contacts
```

## Жизненный Цикл Модуля (Mermaid)

```mermaid
stateDiagram-v2
    [*] --> Uninstalled
    
    Uninstalled --> Install_Pending : Install requested
    Install_Pending --> Installed : Run Migrations & Seed
    Install_Pending --> Uninstalled : Install Failed
    
    Installed --> Enabling : Enable requested
    Enabling --> Enabled : Register Routes & UI
    Enabling --> Installed : Enable Failed
    
    Enabled --> Disabling : Disable requested
    Disabling --> Installed : Unregister Routes & UI
    
    Installed --> Uninstall_Pending : Uninstall requested
    Uninstall_Pending --> Uninstalled : Run Down-Migrations & Cleanup
    Uninstall_Pending --> Installed : Uninstall Failed
```

---

## Hard vs Optional Dependencies

Любой модуль декларирует два типа зависимостей в manifest:

### Hard Dependency (required)
Модуль **не может работать** без этой зависимости. ModuleManager блокирует активацию, если hard dependency не выполнена.

```
Пример: POS требует product-catalog
→ При попытке активировать POS без product-catalog:
  Ошибка: «POS требует Product Catalog (включён в Core Platform)»
```

### Optional Dependency (soft)
Модуль работает без неё. Если зависимость активирована — появляются **дополнительные возможности**.

```
Пример: Inventory + Procurement (optional)
Inventory без Procurement → всё работает, ручное оприходование
Inventory + Procurement   → автозаказ при низком остатке, привязка к закупкам
```

## Internal Platform Capabilities vs Commercial Products

| Тип | Примеры | Продаётся отдельно? |
|---|---|---|
| **Internal Platform Capability** | product-catalog, order-engine, payment-engine, customer-engine | ❌ Входит в Core |
| **Commercial Module** | CRM, Inventory, POS, Finance | ✅ Лицензируется отдельно |

Клиент не видит внутренние capabilities как отдельные продукты для покупки.

## Полный Module Manifest

См. полный формат YAML-манифеста с entitlements, migrations, navigation, events, UI extensions:
→ [54-MODULE-LIFECYCLE.md](./54-MODULE-LIFECYCLE.md)

## Entitlement Engine

Каждый модуль работает через единственный интерфейс:
→ `EntitlementService.allows(tenantId, capability)` — никогда напрямую к Billing/Stripe
→ [53-ENTITLEMENT-ENGINE.md](./53-ENTITLEMENT-ENGINE.md)
