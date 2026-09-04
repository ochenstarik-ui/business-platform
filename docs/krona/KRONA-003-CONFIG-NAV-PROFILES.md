# KRONA-003 — Configuration-Driven Modules, Navigation & Business Profiles

<!-- normative:start -->
> **Reference** · **Pilot 1: Not applicable**  
> Авторская спецификация разработки (KRONA-серия). Реализационный ориентир, не нормативный контракт: при конфликте с нормативными `docs/*` и ADR приоритет у них (объём и технические решения). Индекс и сверка — `README.md`.
<!-- normative:end -->

**Проект:** Бизнес-экосистема «Крона»  
**Дата:** 2026-09-04  
**Статус:** архитектурное решение / готово к постановке в разработку  
**Приоритет:** критический  
**Связано:** KRONA-002 — Frontend Foundation, Application Shell & i18n

---

# 1. Цель

Сделать «Крону» универсальной бизнес-платформой, в которой интерфейс и структура бизнеса не жёстко зашиты под одну отрасль.

Главный принцип:

> Крона строится из универсальных бизнес-модулей, а конкретный тип бизнеса определяется конфигурацией, включёнными разделами, сущностями, полями, связями, статусами, формами и отраслевыми профилями.

Примеры профилей:

```text
Restaurant / Delivery
Car Wash
Auto Service
Retail
Online Store
Beauty
Services
Wholesale
Production
Custom
```

---

# 2. Что НЕ делаем

Не создаём отдельные независимые продукты:

```text
Krona Restaurant
Krona Car Wash
Krona Shop
Krona Beauty
```

Не создаём разные codebase для каждой отрасли.

Не хардкодим меню под ресторан.

Не хардкодим поля клиента под конкретный бизнес.

Не хардкодим sidebar массивом навигации внутри frontend.

---

# 3. Что делаем

Создаём:

```text
Krona Core
+
Universal Modules
+
Entity / Module Engine
+
Configuration Engine
+
Business Profiles
```

Схема:

```text
КРОНА CORE

CRM
Sales
Inventory
Documents
Finance
Tasks
Marketing
Analytics
Website
Automation
AI
...

        ↓

BUSINESS PROFILE

Restaurant
Car Wash
Beauty
Retail
Service
etc.

        ↓

CONFIGURATION

Visible Modules
Visible Sections
Entities
Fields
Relations
Statuses
Views
Forms
Permissions
Automations
```

---

# 4. Основная модель навигации

Основное левое меню содержит только модули первого уровня.

Например:

```text
Главная
CRM
Продажи
Склад
Документы
Финансы
Задачи
Маркетинг
Аналитика
Сайт
AI
Настройки
```

При нажатии на основной модуль sidebar НЕ раскрывается.

Открывается главная страница модуля.

Верхняя горизонтальная навигация показывает подразделы выбранного модуля.

Пример:

```text
CRM

Обзор | Клиенты | Компании | Поставщики | Контакты | Сегменты
```

Пример:

```text
СКЛАД

Обзор | Товары | Категории | Остатки | Склады | Партии | Серии
```

Пример:

```text
ДОКУМЕНТЫ

Обзор | Приходные | Расходные | Перемещения | Списания | Инвентаризации | Возвраты
```

---

# 5. Главное правило

Навигация не является статичной.

Она строится на основе:

```text
Tenant Configuration
↓
Business Profile
↓
Enabled Modules
↓
Enabled Sections
↓
Permissions
↓
Navigation Renderer
```

---

# 6. Универсальные модули

Предварительный список основных модулей:

```text
Home
CRM
Sales
Inventory
Documents
Finance
Tasks
Projects
Marketing
Analytics
Website
Automation
AI
Integrations
Settings
```

Отраслевые функции могут подключаться как дополнительные модули:

```text
Production
Delivery
POS
Service
Bookings
Loyalty
Procurement
Manufacturing
Help Desk
etc.
```

---

# 7. CRM

CRM не должен быть только «клиенты».

Пример базовой структуры:

```text
CRM

Обзор
Клиенты
Компании
Поставщики
Контакты
Лиды
Партнёры
Подрядчики
Сегменты
История
```

Но конкретный tenant видит только включённые разделы.

Например ресторан:

```text
CRM
✓ Клиенты
✓ Поставщики
✓ Сегменты
□ Лиды
□ Партнёры
□ Подрядчики
```

Автомойка:

```text
CRM
✓ Клиенты
✓ Автомобили
✓ Компании
□ Поставщики
□ Лиды
```

---

# 8. Склад

Базовая структура:

```text
СКЛАД

Обзор
Товары
Категории
Остатки
Склады
Партии
Серии
Единицы измерения
```

Дополнительно:

```text
Сырьё
Полуфабрикаты
Комплекты
Характеристики
Модификаторы
```

Включается по профилю бизнеса.

---

# 9. Документы

Документы должны быть отдельным универсальным модулем.

Пример:

```text
ДОКУМЕНТЫ

Обзор
Приходные накладные
Расходные накладные
Перемещения
Списания
Инвентаризации
Возвраты
Акты
Счета
Заказы поставщикам
```

Не все виды документов обязаны отображаться у каждого бизнеса.

---

# 10. Продажи

```text
ПРОДАЖИ

Обзор
Заказы
Сделки
Счета
Оплаты
Возвраты
Воронки
Кассы
```

Для ресторана могут быть включены:

```text
Заказы
Оплаты
Возвраты
Кассы
```

Для B2B:

```text
Сделки
Счета
Оплаты
Воронки
```

---

# 11. Финансы

```text
ФИНАНСЫ

Обзор
Доходы
Расходы
Платежи
Счета
ДДС / Cash Flow
Категории
Контрагенты
Отчёты
```

---

# 12. Маркетинг

```text
МАРКЕТИНГ

Обзор
Кампании
Акции
Рассылки
Контент
Соцсети
Календарь
Аудитории
Сегменты
```

---

# 13. Аналитика

```text
АНАЛИТИКА

Обзор
Продажи
Клиенты
Товары
Склад
Финансы
Маркетинг
Пользовательские отчёты
```

---

# 14. Сайт

Сайт становится частью Кроны.

```text
САЙТ

Обзор
Страницы
Каталог / Меню
Баннеры
Акции
SEO
Контент
Доставка
Настройки
```

Сайт не должен иметь отдельную копию товаров.

Источник данных:

```text
Catalog / Inventory / CRM / Sales
↓
Website
```

---

# 15. Настройки структуры бизнеса

Главный раздел:

```text
Настройки
→ Структура бизнеса
```

Здесь пользователь управляет:

```text
Модули
Разделы
Сущности
Поля
Связи
Формы
Представления
Статусы
Права
Автоматизации
```

---

# 16. Включение и скрытие модулей

Пример:

```text
CRM                 ON
Продажи             ON
Склад               ON
Документы           ON
Финансы             ON
Маркетинг           ON
Аналитика           ON
Сайт                ON
Производство        OFF
Доставка            ON
POS                 ON
Сервис              OFF
```

Скрытый модуль:

- не отображается в sidebar;
- не должен быть доступен пользователю через обычную навигацию;
- permissions и entitlements проверяются отдельно;
- данные не удаляются автоматически.

---

# 17. Настройка разделов модуля

Например:

```text
CRM
✓ Клиенты
✓ Компании
✓ Поставщики
✓ Контакты
□ Лиды
□ Партнёры
□ Подрядчики
```

Sidebar по-прежнему показывает только:

```text
CRM
```

Верхняя навигация:

```text
Обзор | Клиенты | Компании | Поставщики | Контакты
```

---

# 18. Business Profiles

Business Profile — готовая стартовая конфигурация.

Он НЕ является отдельным приложением.

Профиль задаёт:

```text
enabled modules
enabled sections
entity templates
field templates
relations
statuses
views
forms
permissions defaults
automation presets
dashboard presets
```

---

# 19. Первый запуск

При первоначальной настройке:

```text
Какой у вас бизнес?

○ Ресторан / доставка
○ Розничный магазин
○ Интернет-магазин
○ Автомойка
○ Автосервис
○ Салон красоты
○ Услуги
○ Производство
○ Оптовая торговля
○ Другое
```

После выбора применяется preset.

После применения пользователь может изменить любую разрешённую настройку.

---

# 20. Restaurant Profile

Пример preset:

```text
CRM
✓ Клиенты
✓ Поставщики

Продажи
✓ Заказы
✓ Оплаты
✓ Возвраты
✓ Кассы

Склад
✓ Товары
✓ Сырьё
✓ Остатки
✓ Склады

Документы
✓ Приходные
✓ Списания
✓ Перемещения
✓ Инвентаризации

Дополнительные модули
✓ Production
✓ Recipes / Tech Cards
✓ Delivery
✓ Couriers
✓ POS
✓ Loyalty
✓ Website
✓ Stop List
```

---

# 21. Restaurant — поля клиента

Пример автоматически подключаемых полей:

```text
Имя
Телефон
Email
Дата рождения
Основной адрес
Дополнительные адреса
Бонусный баланс
Количество заказов
Средний чек
Последний заказ
Комментарий
```

Дополнительно можно включать:

```text
Любимые блюда
Предпочтительный способ оплаты
Источник клиента
Сегмент
```

---

# 22. Restaurant — товары

Для ресторанного профиля сущность товара может расширяться:

```text
Название
Категория
Цена
Фото
Описание
Вес
Калорийность
Модификаторы
Техкарта
Сырьё
Стоп-лист
Доступность по точкам
Время приготовления
```

---

# 23. Car Wash Profile

Пример:

```text
CRM
✓ Клиенты
✓ Автомобили

Продажи / Service
✓ Заказы-наряды
✓ Услуги
✓ Оплаты

Склад
✓ Материалы
✓ Расходники

Документы
✓ Приход
✓ Списание

Дополнительно
✓ Запись
✓ Посты мойки
✓ Исполнители
✓ Loyalty
```

---

# 24. Клиент и автомобиль

Автомобиль не должен быть обычным текстовым custom field.

Нужна отдельная entity:

```text
Customer
↓ 1:N
Vehicle
```

Пример:

```text
Иван Петров
├── Toyota Camry A123AA
└── BMW X5 B456BB
```

Vehicle:

```text
Марка
Модель
Год
Госномер
VIN
Цвет
Пробег
Комментарий
```

---

# 25. Entity Engine

Для такой архитектуры Entity Engine является фундаментом.

Он должен поддерживать:

```text
Entities
Fields
Relations
Views
Forms
Statuses
Actions
Permissions
Validation
Events
Audit
```

---

# 26. Entity Definition

Условный пример:

```json
{
  "key": "vehicle",
  "module": "crm",
  "label_key": "entities.vehicle",
  "enabled": true
}
```

---

# 27. Field Definition

Пример:

```json
{
  "entity": "vehicle",
  "key": "license_plate",
  "type": "string",
  "required": true,
  "label_key": "vehicle.fields.licensePlate"
}
```

---

# 28. Relation Definition

Пример:

```json
{
  "from": "customer",
  "to": "vehicle",
  "type": "one-to-many"
}
```

---

# 29. Поддерживаемые типы полей

Минимально:

```text
string
text
integer
decimal
money
boolean
date
datetime
time
email
phone
url
select
multiselect
status
user
entity-reference
file
image
address
json
```

---

# 30. Forms

Форма сущности строится на конфигурации.

Например:

```text
Customer Form
├── Основное
│   ├── Имя
│   ├── Телефон
│   └── Email
├── Дополнительно
│   ├── День рождения
│   └── Источник
└── Связанные данные
    └── Автомобили
```

---

# 31. Views

Каждая entity должна иметь configurable views:

```text
List View
Card View
Detail View
Kanban View
Calendar View
Dashboard Widget
```

---

# 32. Navigation Renderer

Frontend не должен иметь жёсткий список меню.

```text
getNavigationConfig()
↓
filter by enabled modules
↓
filter by sections
↓
filter by permissions
↓
render sidebar
↓
render top navigation
```

---

# 33. Пример конфигурации навигации

```json
{
  "module": "crm",
  "enabled": true,
  "label_key": "navigation.crm",
  "sections": [
    {"key": "overview", "enabled": true},
    {"key": "customers", "enabled": true},
    {"key": "companies", "enabled": true},
    {"key": "suppliers", "enabled": true}
  ]
}
```

Результат:

```text
CRM

Обзор | Клиенты | Компании | Поставщики
```

---

# 34. Права и конфигурация — разные вещи

```text
Configuration
≠
Permissions
```

Configuration отвечает:

> функция нужна этому бизнесу?

Permissions отвечает:

> этому пользователю разрешено её видеть/использовать?

---

# 35. Entitlements

Отдельный слой:

```text
Configuration
Permissions
Entitlements
```

Итог:

```text
Feature visible =
module enabled
AND section enabled
AND entitlement active
AND permission granted
```

---

# 36. Business Profile не блокирует ручную настройку

После выбора Restaurant пользователь может:

```text
+ включить Production
- убрать Marketing
+ добавить сущность "Банкеты"
+ добавить поле "Количество гостей"
+ добавить новый статус
```

Preset — только стартовая конфигурация.

---

# 37. Custom Entities

Примеры:

```text
Банкеты
Абонементы
Автомобили
Объекты
Оборудование
Пациенты
Животные
Квартиры
Проекты клиента
```

---

# 38. Custom Module Builder

В будущем пользователь может создать отдельный custom module:

```text
БАНКЕТЫ

Обзор | Заявки | Бронирования | Меню | Оплаты
```

---

# 39. Dashboard Presets

Restaurant:

```text
Заказы сегодня
Выручка
Средний чек
Кухня
Доставка
Стоп-лист
Остатки
```

Car Wash:

```text
Записи сегодня
Загрузка постов
Выручка
Автомобили
Повторные клиенты
Исполнители
```

---

# 40. Status Presets

Restaurant Order:

```text
NEW
ACCEPTED
COOKING
READY
DELIVERY
COMPLETED
CANCELLED
```

Car Wash Work Order:

```text
BOOKED
ARRIVED
IN_PROGRESS
READY
PAID
COMPLETED
CANCELLED
```

Machine values стабильны, UI локализуется через i18n.

---

# 41. i18n

Все системные элементы работают через ключи:

```text
navigation.crm
navigation.inventory
navigation.documents
crm.customers.title
crm.suppliers.title
inventory.products.title
documents.receipts.title
documents.writeOffs.title
```

Custom entity может иметь:

```text
labels.ru
labels.en
```

---

# 42. Backend Architecture

Backend хранит:

```text
tenant configuration
enabled modules
enabled sections
entity definitions
field definitions
relations
forms
views
statuses
business profile
```

---

# 43. Tenant Model

```text
Tenant
├── business_profile
├── locale
├── timezone
├── enabled_modules
└── configuration_version
```

---

# 44. Configuration Versioning

```text
configuration_version = 42
```

Нужно для:

- audit;
- rollback;
- migration;
- debugging;
- cache invalidation.

---

# 45. Audit

Все изменения структуры бизнеса аудируются.

Пример:

```text
ADMIN
Disabled CRM → Leads

ADMIN
Added Customer field "Favorite restaurant"

ADMIN
Enabled Delivery module
```

---

# 46. Dependency Rules

```text
Delivery
requires
Orders
```

```text
Recipes
requires
Products
+ Inventory
```

```text
Website Catalog
requires
Products
```

Configuration Engine проверяет зависимости.

---

# 47. Preset Upgrade

Обновление шаблона не должно ломать уже настроенный tenant.

```text
Profile v1
↓
tenant customized
↓
Profile v2 available
```

Новые возможности предлагаются, но пользовательские настройки не перезаписываются автоматически.

---

# 48. Архитектурная формула

```text
Krona Core
+
Module Registry
+
Configuration Engine
+
Entity Engine
+
Business Profiles
+
Permissions
+
Entitlements
+
i18n
```

---

# 49. Рекомендуемое основное меню

Базовый системный набор:

```text
Главная
CRM
Продажи
Склад
Документы
Финансы
Задачи
Маркетинг
Аналитика
Сайт
AI
Настройки
```

Но реальный sidebar формируется динамически.

---

# 50. Главное UX-правило

```text
LEFT SIDEBAR
= основные модули

TOP NAV
= разделы текущего модуля

PAGE
= конкретное рабочее пространство
```

Sidebar не раскрывает подменю.

---

# 51. Модульная главная страница

Каждый модуль открывается на Overview.

```text
CRM → Overview
Inventory → Overview
Documents → Overview
```

---

# 52. Что изменить в KRONA-002

KRONA-002 должен учитывать:

1. Dynamic Sidebar.
2. Dynamic Top Navigation.
3. Module Registry.
4. Section Registry.
5. Tenant Configuration.
6. Business Profile.
7. Entity Engine integration.
8. Permission filtering.
9. Entitlement filtering.
10. i18n для всех системных элементов.

---

# 53. Frontend Requirements

```text
NavigationRenderer
ModuleSidebar
ModuleTopNavigation
ModuleOverview
EntityList
EntityForm
EntityDetail
DynamicFieldRenderer
DynamicFormRenderer
PermissionGate
EntitlementGate
```

---

# 54. Backend Requirements

```text
ConfigurationService
ModuleRegistryService
EntityDefinitionService
FieldDefinitionService
RelationDefinitionService
FormDefinitionService
ViewDefinitionService
BusinessProfileService
```

---

# 55. Порядок реализации

```text
1. Module Registry
2. Navigation Configuration
3. Dynamic Sidebar
4. Dynamic Top Navigation
5. Business Profile model
6. Restaurant preset
7. Entity definitions
8. Field definitions
9. Relations
10. Dynamic forms
11. Dynamic views
12. Permissions
13. Entitlements
14. Profile editor
15. Custom entity builder
```

---

# 56. Первый реальный профиль

Первым полным профилем сделать:

```text
Restaurant / Delivery
```

Причины:

- есть реальный бизнес для тестирования;
- есть два бизнеса;
- есть реальная работа на Frontpad;
- есть сайт WordPress, который нужно заменить;
- можно проверить CRM, Sales, Inventory, Documents, Finance, Website, Delivery, Production и Analytics.

---

# 57. Второй тестовый профиль

После Restaurant:

```text
Car Wash
```

Проверочный процесс:

```text
Customer
→ Vehicle
→ Booking
→ Work Order
→ Service
→ Payment
```

Если оба профиля работают на одном ядре без отраслевого hardcode — архитектура универсальна.

---

# 58. Definition of Done

```text
✓ sidebar строится из configuration
✓ top navigation строится динамически
✓ можно включать/выключать модули
✓ можно включать/выключать sections
✓ permissions фильтруют UI
✓ entitlements фильтруют UI
✓ Business Profile применяется к tenant
✓ Restaurant preset существует
✓ Car Wash preset не требует изменения core
✓ можно добавлять custom fields
✓ можно создавать relations
✓ можно расширять Customer
✓ можно создавать Vehicle entity
✓ формы строятся на metadata
✓ списки строятся на views
✓ конфигурация версионируется
✓ изменения аудируются
✓ i18n поддерживает system + custom labels
```

---

# 59. Основной архитектурный вывод

«Крона» должна быть не отраслевой программой, а:

> Универсальной конфигурируемой бизнес-платформой, где отрасль определяется профилем, а интерфейс автоматически формируется из активных модулей, сущностей, разделов, полей, связей и прав доступа.

Ресторан — первый реальный профиль и первая полностью рабочая вертикаль.

Но ядро с самого начала остаётся универсальным.

---

# 60. Финальная схема

```text
                         КРОНА CORE
                              │
         ┌────────────────────┼────────────────────┐
         │                    │                    │
   Module Registry      Entity Engine      Configuration Engine
         │                    │                    │
         └────────────────────┼────────────────────┘
                              │
                    Business Profiles
                              │
          ┌───────────────────┼───────────────────┐
          │                   │                   │
      Restaurant          Car Wash             Retail
          │                   │                   │
          └───────────────────┼───────────────────┘
                              │
                      Tenant Configuration
                              │
             ┌────────────────┼────────────────┐
             │                │                │
         Modules          Sections         Entities
             │                │                │
          Fields          Relations          Views
             │                │                │
          Forms          Permissions      Automations
                              │
                              ↓
                      Dynamic Frontend
```
