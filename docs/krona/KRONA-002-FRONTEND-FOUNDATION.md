# KRONA-002 — Frontend Foundation, Application Shell & i18n

<!-- normative:start -->
> **Reference** · **Pilot 1: Not applicable**  
> Авторская спецификация разработки (KRONA-серия). Реализационный ориентир, не нормативный контракт: при конфликте с нормативными `docs/*` и ADR приоритет у них (объём и технические решения). Индекс и сверка — `README.md`.
<!-- normative:end -->

**Проект:** Бизнес-экосистема «Крона»  
**Статус:** готово к постановке в разработку  
**Дата:** 2026-09-04  
**Приоритет:** высокий  
**Предыдущий этап:** KRONA-001 — Infrastructure Foundation & Release Management

---

# 1. Цель

Сформировать правильный frontend-фундамент «Кроны» до начала масштабной разработки backend-модулей.

Основной принцип:

> Сначала проектируем правильный пользовательский интерфейс, структуру продукта и пользовательские сценарии. Затем под них фиксируем API-контракты и последовательно подключаем реальный backend вертикальными срезами.

Не делать сначала «полный backend», а потом пытаться подстроить под него интерфейс.

Не делать и статичный дизайн без архитектуры.

Нужно создать полноценный интерактивный frontend-каркас, который уже выглядит и ощущается как настоящий продукт, но на первом этапе может работать на mock-данных.

---

# 2. Общая стратегия разработки

Рекомендуемый порядок:

```text
Design System
↓
Application Shell
↓
Navigation Model
↓
Clickable Frontend
↓
Mock API / Mock Data
↓
User Flows
↓
OpenAPI / Domain Contracts
↓
Backend Foundation
↓
Первый вертикальный backend slice
↓
Подключение frontend к реальному API
↓
Следующий slice
```

Главная цель — не строить backend «в вакууме».

---

# 3. Почему Frontend-First

«Крона» — большая модульная бизнес-система.

В ней будут:

- CRM;
- Продажи;
- Проекты;
- Маркетинг;
- Аналитика;
- AI-команда;
- Контент;
- Финансы;
- Автоматизации;
- Интеграции;
- Администрирование;
- Update Center;
- другие модули.

Если сначала написать весь backend, а только потом проектировать UX, высок риск:

- неудобных API;
- лишних сущностей;
- неправильных статусов;
- неудобных permission-моделей;
- дублирования;
- несогласованной навигации;
- сложной переделки backend после появления реальных пользовательских сценариев.

Поэтому UI/UX должен стать одним из источников требований к backend.

---

# 4. Что означает Frontend-First

Frontend-first не означает «сначала только красота».

Нужно одновременно заложить:

- frontend architecture;
- design system;
- routing;
- state model;
- permissions UI;
- form patterns;
- table patterns;
- loading/error/empty states;
- mock service layer;
- data contracts;
- API interface boundaries;
- localization;
- accessibility;
- responsiveness;
- theme support.

---

# 5. Главный продуктовый каркас

Предварительная верхнеуровневая структура:

```text
КРОНА
│
├── Главная / Dashboard
├── Проекты
├── CRM
├── Продажи
├── Маркетинг
├── Аналитика
├── AI-команда
├── Контент
├── Финансы
├── Автоматизации
├── Интеграции
└── Настройки / Администрирование
```

Эта структура должна быть валидирована на реальном clickable frontend.

---

# 6. Три уровня навигации

Ключевая модель:

```text
Компания
↓
Проект
↓
Модуль
```

Например:

```text
ООО "Компания"
↓
Проект "Основной бизнес"
↓
CRM
```

или:

```text
ООО "Компания"
↓
Проект "Ресторан №1"
↓
Marketing
```

Эта модель должна быть единообразной во всех модулях.

---

# 7. Application Shell

Нужно реализовать общий каркас приложения.

Обязательные элементы:

```text
Sidebar
Header
Company Switcher
Project Switcher
Global Search / Command Palette
Notifications
User Menu
Breadcrumbs
Module Navigation
Settings Entry
```

---

# 8. Sidebar

Sidebar должен:

- поддерживать desktop;
- поддерживать collapsed mode;
- иметь mobile drawer;
- отображать доступные пользователю модули;
- учитывать permissions;
- поддерживать badges;
- поддерживать active state;
- быть полностью локализован.

Пример:

```text
Главная
Проекты
CRM
Продажи
Маркетинг
Аналитика
AI-команда
Контент
Финансы
Автоматизации
Интеграции
```

---

# 9. Header

Header:

- текущая компания;
- текущий проект;
- глобальный поиск;
- уведомления;
- быстрые действия;
- язык;
- профиль;
- help/support entry.

---

# 10. Company Switcher

Пользователь может быть участником нескольких компаний.

Пример:

```text
Компания A
Компания B
Компания C
```

Frontend должен переключать tenant context без полной потери UX state, если это безопасно.

---

# 11. Project Switcher

Внутри компании:

```text
Основной проект
Филиал 1
Филиал 2
Новый проект
```

Контекст проекта должен влиять на:

- CRM;
- Marketing;
- Analytics;
- AI;
- Content;
- другие модули.

---

# 12. Global Search / Command Palette

Предусмотреть единый быстрый поиск:

```text
Ctrl / Cmd + K
```

В будущем он должен уметь искать:

- контакты;
- компании;
- сделки;
- проекты;
- задачи;
- документы;
- настройки;
- команды;
- AI actions.

---

# 13. Design System

До массовой разработки страниц нужно зафиксировать единый набор компонентов.

Базовые:

```text
Button
IconButton
Input
Textarea
Select
Combobox
Checkbox
Radio
Switch
DatePicker
DateTimePicker
Modal
Drawer
Popover
Tooltip
Dropdown
Tabs
Table
DataGrid
Card
Badge
Avatar
Pagination
Breadcrumbs
Alert
Toast
Skeleton
EmptyState
ErrorState
LoadingState
CommandPalette
```

---

# 14. Business Components

Дополнительно создать reusable-компоненты:

```text
EntityHeader
EntityTimeline
ActivityFeed
StatusBadge
MoneyValue
UserPicker
CompanyPicker
ProjectPicker
TagPicker
OwnerPicker
PermissionGate
AuditEntry
FileUploader
MediaPicker
CommentComposer
```

---

# 15. Таблицы

Таблицы — один из главных UI-паттернов бизнес-системы.

Нужно сразу поддержать:

- sorting;
- filtering;
- search;
- pagination;
- column visibility;
- resizing;
- saved views;
- bulk actions;
- row actions;
- selection;
- loading;
- empty state;
- server-side mode;
- localization.

---

# 16. Формы

Единый form layer:

- schema validation;
- localized validation;
- dirty state;
- cancel protection;
- save state;
- async validation;
- permission-aware fields;
- reusable field wrappers;
- accessibility.

---

# 17. UI States

Каждая страница должна иметь:

```text
loading
success
empty
error
forbidden
not-found
offline/degraded
```

Нельзя проектировать только happy path.

---

# 18. Темы

Сразу заложить:

```text
light
soft-light
dark
```

Поскольку «Крона» рассчитана на длительную работу, интерфейс не должен быть чрезмерно ярким.

Настройка темы:

- user preference;
- system preference;
- persisted setting.

---

# 19. Responsive

Приоритет:

1. Desktop — основной рабочий интерфейс.
2. Tablet — адаптация.
3. Mobile — отдельная компактная компоновка.

Не пытаться просто уменьшить desktop layout до телефона.

---

# 20. Clickable Product на mock-данных

Первый продуктовый прототип должен включать:

```text
Dashboard
Projects
CRM
Marketing
Analytics
AI Team
Content Studio
Settings
Update Center
```

Даже если часть функций пока работает через mock service.

---

# 21. Mock Architecture

Не разбрасывать mock-data напрямую по компонентам.

Использовать отдельный слой:

```text
UI
↓
Frontend Service Layer
↓
API Interface
↓
Mock Adapter
```

Позже:

```text
Mock Adapter
→ Real HTTP Adapter
```

Компоненты не должны знать, mock это или backend.

---

# 22. API-first boundaries

Frontend может быть первым по реализации, но границы API проектируются параллельно.

Например:

```text
ProjectsService
CRMService
MarketingService
AnalyticsService
SettingsService
UpdateService
```

Каждый service работает через typed contracts.

---

# 23. Первый backend vertical slice

После clickable shell не писать весь backend сразу.

Первый реальный slice рекомендуется:

```text
Authentication
↓
Tenant / Company
↓
Users / Roles
↓
Projects
↓
CRM Contacts
↓
CRM Companies
↓
Deals
↓
Tasks
```

CRM подходит как первый вертикальный slice, потому что проверяет практически всю платформенную архитектуру.

---

# 24. Почему CRM первым

CRM затрагивает:

- tenants;
- users;
- permissions;
- ownership;
- projects;
- contacts;
- companies;
- deals;
- tasks;
- files;
- comments;
- timeline;
- audit;
- notifications;
- search;
- filtering.

Если CRM корректно проходит весь frontend/backend stack, архитектура остальных модулей становится значительно понятнее.

---

# 25. Обязательная мультиязычность

Мультиязычность должна быть встроена с первого frontend-компонента.

Начальные языки:

```text
ru — основной
en — дополнительный
```

Архитектура должна позволять добавлять новые языки без переделки компонентов.

---

# 26. Главное правило i18n

Запрещено hardcode-ить пользовательские строки в компонентах.

Нельзя:

```tsx
<Button>Сохранить</Button>
```

Нужно:

```tsx
<Button>{t('common.actions.save')}</Button>
```

Это правило должно контролироваться code review / linting, где это возможно.

---

# 27. Структура переводов

Рекомендуется разнести переводы по доменам.

```text
locales/
├── ru/
│   ├── common.json
│   ├── navigation.json
│   ├── auth.json
│   ├── dashboard.json
│   ├── projects.json
│   ├── crm.json
│   ├── sales.json
│   ├── marketing.json
│   ├── analytics.json
│   ├── ai.json
│   ├── content.json
│   ├── finance.json
│   ├── automations.json
│   ├── integrations.json
│   ├── settings.json
│   ├── updates.json
│   ├── validation.json
│   └── errors.json
└── en/
    └── те же namespace-файлы
```

---

# 28. Формат ключей

Ключи должны быть стабильными и семантическими.

Примеры:

```text
common.actions.save
common.actions.cancel
common.actions.delete
common.actions.create

navigation.dashboard
navigation.projects
navigation.crm
navigation.marketing

crm.contacts.title
crm.contacts.create
crm.contacts.empty

settings.language.title
settings.language.ru
settings.language.en

updates.currentVersion
updates.availableVersion
updates.installNow
updates.schedule
```

Не использовать текст как ключ.

Плохо:

```text
"Сохранить": "Save"
```

Хорошо:

```text
common.actions.save
```

---

# 29. Locale model

На уровне пользователя:

```text
User
├── locale
├── timezone
├── date_format preference (optional)
└── number_format preference (optional)
```

На уровне tenant:

```text
Tenant
└── default_locale
```

Приоритет определения языка:

```text
user.locale
↓
tenant.default_locale
↓
browser/system locale
↓
ru
```

---

# 30. Language Switcher

В Header / User Settings:

```text
Русский
English
```

Переключение языка:

- без logout;
- без потери текущей страницы;
- с сохранением настройки;
- с мгновенным обновлением UI.

---

# 31. Даты и время

Нельзя вручную собирать строки вроде:

```text
04.09.2026
```

Использовать locale-aware formatter.

Например:

```text
ru → 4 сентября 2026 г.
en → September 4, 2026
```

Timezone должен учитываться отдельно от locale.

---

# 32. Числа

Пример:

```text
ru → 1 234 567,89
en → 1,234,567.89
```

Использовать стандартные locale formatters.

---

# 33. Валюта

Внутри domain-модели:

```text
amount_minor
currency
```

Отображение:

```text
ru-RU + RUB → 12 450,00 ₽
en-US + USD → $12,450.00
```

Не хранить отформатированную валюту как строку в БД.

---

# 34. Проценты

```text
ru → 12,5 %
en → 12.5%
```

Также через locale formatter.

---

# 35. Pluralization

Использовать plural rules библиотеки i18n.

Пример:

```text
1 контакт
2 контакта
5 контактов
```

и:

```text
1 contact
2 contacts
```

Нельзя делать ручные if-конструкции под каждый язык.

---

# 36. Interpolation

Пример:

```ts
t('crm.contacts.count', { count })
```

или:

```ts
t('updates.versionAvailable', { version: '0.4.2' })
```

---

# 37. Backend errors

Backend не должен возвращать готовый русский UI-текст как основной контракт.

Нужно:

```json
{
  "code": "CRM_CONTACT_NOT_FOUND",
  "details": {}
}
```

Frontend:

```text
errors.crm.contactNotFound
```

Это позволяет переводить ошибку на текущий язык пользователя.

---

# 38. Validation errors

Также через коды.

Например:

```text
validation.required
validation.email
validation.minLength
validation.maxLength
validation.invalidPhone
```

---

# 39. Enum и Status

В БД и API хранить стабильные machine values.

Например:

```text
deal_status = WON
```

UI:

```text
ru → Выиграна
en → Won
```

Ключ:

```text
crm.deals.status.won
```

Это правило касается:

- status;
- role;
- task type;
- notification type;
- module name;
- payment state;
- update state;
- automation state;
- AI job state.

---

# 40. Системные роли

Например:

```text
OWNER
ADMIN
MANAGER
MARKETER
ANALYST
VIEWER
```

Локализация:

```text
roles.owner
roles.admin
roles.manager
...
```

Machine value никогда не переводится.

---

# 41. Dynamic user content

Не переводить автоматически:

- имя компании;
- имя контакта;
- название проекта;
- пользовательские комментарии;
- пользовательские custom fields.

Переводятся только системные UI-элементы и системные сущности.

---

# 42. Custom Fields и i18n

Для пользовательских полей желательно предусмотреть:

```text
label translations optional
```

Например:

```json
{
  "key": "delivery_type",
  "labels": {
    "ru": "Тип доставки",
    "en": "Delivery type"
  }
}
```

Если английского значения нет — fallback на основной label.

---

# 43. Мультиязычные шаблоны

В будущем:

- email templates;
- notification templates;
- AI prompts;
- document templates;
- marketing templates

должны иметь locale.

Например:

```text
template_locale = ru
template_locale = en
```

---

# 44. AI и язык

AI-модуль должен получать:

```text
user_locale
tenant_default_locale
content_language
```

Важно различать:

- язык интерфейса;
- язык создаваемого контента.

Например:

```text
UI = ru
Post language = en
```

Это разные настройки.

---

# 45. Accessibility

С первого этапа:

- keyboard navigation;
- focus states;
- aria labels;
- form labels;
- contrast;
- screen-reader friendly states;
- no color-only status meaning.

Accessibility labels также проходят через i18n.

---

# 46. Frontend architecture

Рекомендуемая логическая структура:

```text
src/
├── app/
├── pages/
├── modules/
├── entities/
├── features/
├── shared/
│   ├── ui/
│   ├── lib/
│   ├── api/
│   ├── i18n/
│   └── config/
└── locales/
```

Точная структура должна соответствовать текущему stack проекта, но принцип модульности обязателен.

---

# 47. State management

Разделить:

```text
Server State
Client UI State
Form State
Auth/Tenant Context
```

Не хранить всё в одном глобальном store.

Server state должен уметь:

- caching;
- invalidation;
- retry;
- loading;
- optimistic update там, где безопасно.

---

# 48. Tenant Context

Frontend должен иметь единый `TenantContext`.

```text
tenant_id
tenant_name
permissions
default_locale
settings
```

При переключении tenant:

- invalidate tenant-specific cache;
- переключить project list;
- проверить permissions;
- обновить route context.

---

# 49. Project Context

Аналогично:

```text
project_id
project_name
project_settings
available_modules
```

---

# 50. Permissions

UI не является единственным security boundary, но должен корректно отражать permissions.

Например:

```tsx
<PermissionGate permission="crm.contacts.create">
  <CreateContactButton />
</PermissionGate>
```

Backend всё равно повторно проверяет permission.

---

# 51. Loading Strategy

Использовать:

- skeleton для крупных страниц;
- inline spinner для локальных действий;
- optimistic UI только для обратимых операций;
- понятный retry для ошибок.

---

# 52. Error Boundary

Нужны уровни:

```text
App Error Boundary
Route Error Boundary
Module Error Boundary
Component fallback
```

Ошибка одного виджета не должна обязательно ломать всю систему.

---

# 53. Empty States

Не просто:

```text
Нет данных
```

А:

```text
У вас пока нет контактов.
Создайте первый контакт или импортируйте список.

[Создать контакт]
[Импортировать]
```

Всё через i18n.

---

# 54. Notifications

Единый UI паттерн:

- toast;
- persistent notification center;
- system alerts;
- background job status.

Системные notifications должны использовать event code + localization key.

---

# 55. Update Center

В KRONA-002 сделать frontend shell Update Center даже до полного updater backend.

Страницы:

```text
Current Version
Available Updates
Changelog
Update Policy
Schedule
Backup History
Update History
Rollback
```

На mock-data.

Это позволит заранее проверить UX будущего production updater.

---

# 56. AI Team Shell

Даже если AI backend будет позже, frontend shell сделать.

Например:

```text
AI Team
├── Orchestrator
├── Business Analyst
├── Business Marketer
├── Tasks
├── Usage
└── Settings
```

Без необходимости сразу реализовывать inference.

---

# 57. Dashboard

Первый Dashboard должен показать продуктовую модель:

```text
Business Health
CRM Summary
Sales
Tasks
Marketing
Analytics
AI Activity
Notifications
Quick Actions
```

Данные сначала mock.

---

# 58. Projects

Нужны:

- project list;
- create project;
- onboarding placeholder;
- project switcher;
- status;
- owner;
- modules;
- recent activity.

---

# 59. CRM shell

Первые страницы:

```text
Contacts
Companies
Deals
Tasks
Activities
```

С полноценными таблицами и формами на mock service.

---

# 60. Marketing shell

```text
Campaigns
Content Calendar
Posts
Channels
Brand Kit
Media Library
```

---

# 61. Analytics shell

```text
Overview
Reports
Competitors
Traffic
Sales
Marketing
Custom dashboards
```

---

# 62. Settings shell

```text
Company
Users
Roles
Permissions
Projects
Modules
Language
Appearance
Notifications
Integrations
AI
Security
Backups
Updates
Audit
```

---

# 63. Frontend-first, но не backend-blind

Во время frontend-разработки необходимо создавать draft contracts.

Например:

```text
GET /projects
POST /projects
GET /crm/contacts
POST /crm/contacts
PATCH /crm/contacts/:id
```

Но не обязательно сразу реализовывать сервер.

Это позволяет избежать frontend, который потом невозможно нормально подключить.

---

# 64. Definition of Ready для backend endpoint

Endpoint можно отдавать в backend-разработку, когда:

- понятен экран;
- понятен user flow;
- определены states;
- определены permissions;
- понятна pagination/filtering;
- определён DTO;
- определены error codes;
- понятен audit requirement;
- i18n не требует backend-generated текста.

---

# 65. Phase Plan

## Phase A — Design Foundation

1. Design tokens.
2. Typography.
3. Spacing.
4. Themes.
5. Core UI components.
6. Icons.
7. Accessibility baseline.

## Phase B — i18n Foundation

1. i18n library/config.
2. ru/en.
3. namespace structure.
4. locale detection.
5. user locale persistence.
6. date/number/currency formatters.
7. localized validation/errors.
8. lint/code-review rule against hardcoded UI strings.

## Phase C — Application Shell

1. Sidebar.
2. Header.
3. tenant switcher.
4. project switcher.
5. global search.
6. notifications.
7. user menu.
8. language switcher.
9. breadcrumbs.

## Phase D — Shared Business UI

1. DataGrid.
2. filters.
3. forms.
4. EntityHeader.
5. Timeline.
6. Activity Feed.
7. File Uploader.
8. PermissionGate.
9. Empty/Error states.

## Phase E — Clickable Product

1. Dashboard.
2. Projects.
3. CRM.
4. Marketing.
5. Analytics.
6. AI Team.
7. Content Studio.
8. Settings.
9. Update Center.

Все — на typed mock service.

## Phase F — Contracts

1. domain entities;
2. service interfaces;
3. DTO;
4. error codes;
5. pagination;
6. filters;
7. permissions;
8. OpenAPI drafts.

## Phase G — Backend Foundation

1. Auth.
2. Tenant.
3. Users.
4. Roles.
5. Permissions.
6. Projects.
7. Audit.
8. Notifications.
9. Files.
10. Job infrastructure.

## Phase H — First Real Vertical Slice

CRM:

```text
Contacts
Companies
Deals
Tasks
```

Подключить frontend к реальному API.

---

# 66. Definition of Done KRONA-002

KRONA-002 считается завершённой, когда:

```text
✓ существует единый Design System
✓ работает Application Shell
✓ работает Company Switcher
✓ работает Project Switcher
✓ есть Sidebar/Header
✓ есть ru/en
✓ нет hardcoded пользовательских UI-строк
✓ locale сохраняется
✓ даты локализуются
✓ числа локализуются
✓ валюты локализуются
✓ validation локализована
✓ backend error codes готовы к localization
✓ enums имеют machine values
✓ Dashboard кликабелен
✓ Projects кликабелен
✓ CRM shell готов
✓ Marketing shell готов
✓ Analytics shell готов
✓ AI Team shell готов
✓ Content Studio shell готов
✓ Settings shell готов
✓ Update Center shell готов
✓ mock layer отделён от UI
✓ service interfaces типизированы
✓ готовы первые API contracts
✓ themes работают
✓ responsive baseline работает
✓ accessibility baseline есть
```

---

# 67. Что не делать

1. Не hardcode-ить русский текст в компонентах.
2. Не писать сначала весь backend.
3. Не делать UI, привязанный напрямую к mock JSON.
4. Не хранить machine status как локализованный текст.
5. Не смешивать locale и timezone.
6. Не хранить отформатированные числа/валюты в БД.
7. Не делать отдельный дизайн для каждого модуля.
8. Не дублировать таблицы/формы.
9. Не скрывать permission только визуально без backend enforcement.
10. Не делать i18n после завершения frontend.

---

# 68. Рекомендуемый порядок старта

После завершения KRONA-001:

```text
1. Design tokens
2. i18n ru/en
3. Themes
4. App Shell
5. Company/Project context
6. Navigation
7. DataGrid/Form foundation
8. Dashboard
9. Projects
10. CRM shell
11. Settings
12. Marketing/Analytics/AI/Content shells
13. API contracts
14. Backend foundation
15. CRM vertical slice
```

---

# 69. Первый практический milestone KRONA-002

Нужно получить рабочую страницу:

```text
https://krona.ochenstarik.ru
```

где пользователь может:

- войти в тестовый интерфейс;
- увидеть Application Shell;
- переключить компанию;
- переключить проект;
- переключить русский/английский;
- переключить тему;
- открыть Dashboard;
- открыть Projects;
- открыть CRM;
- открыть Marketing;
- открыть Analytics;
- открыть AI Team;
- открыть Content;
- открыть Settings;
- открыть Update Center.

Пока данные могут быть mock, но интерфейс и архитектура должны быть production-oriented.

---

# 70. Итоговое решение

Для «Кроны» использовать стратегию:

```text
FRONTEND-FIRST
+
CONTRACT-DRIVEN
+
VERTICAL BACKEND SLICES
```

То есть:

```text
сначала правильный UX
↓
потом точные контракты
↓
потом backend foundation
↓
потом реальные модули по одному
```

Мультиязычность является частью frontend foundation, а не отдельной будущей функцией.

Начальные языки:

```text
ru
en
```

Все системные UI-строки, статусы, ошибки, validation, roles и navigation работают через стабильные translation keys.

Это позволит в дальнейшем добавить новые языки без переписывания frontend и без изменения machine values в backend.
