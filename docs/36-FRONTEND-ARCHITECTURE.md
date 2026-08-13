# Frontend Architecture

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

В данном документе описана архитектура клиентских приложений Business Platform.

## 1. Выбор фреймворка: React 19 + TypeScript

**Обоснование:**
- **React 19:** Мощная экосистема, зрелость, доступность кадров на рынке. Отлично подходит для создания сложных интерактивных интерфейсов (Page Builder, CRM Builder, Workflow Editor).
- **TypeScript (Strict Mode):** Обязателен для всех пакетов. Гарантирует типобезопасность на этапе компиляции, автодополнение и рефакторинг сложных структур.
- **Сравнение:** Vue 3 сопоставим, но React обладает более широким пулом готовых enterprise-решений. Angular признан слишком избыточным и жестким для гибкой кастомной UI-системы.

## 2. Структура проекта (Monorepo)

Используется монорепозиторий на базе **Turborepo** (или Nx) для шеринга кода.

- `packages/ui`: Библиотека UI-компонентов (Design System). Не содержит бизнес-логики.
- `packages/core`: API клиенты, хуки, типы, утилиты, общие для всех приложений.
- `apps/admin`: Главное приложение Business Platform (React SPA + опциональный SSR).
- `apps/storefront`: Публичная витрина/CMS (Next.js с использованием SSR/SSG для SEO).
- `apps/pos`: Приложение для касс и терминалов (React, PWA, offline-first архитектура).
- `apps/courier`: Мобильное веб-приложение для курьеров (React, PWA).

## 3. Управление состоянием (State Management)

Разделение состояния по области видимости. **Redux не используется** во избежание избыточного бойлерплейта.

- **Server State:** TanStack Query (React Query) — кэширование, инвалидация, optimistic updates, автоматический refetch.
- **Client/UI State:** Zustand — глобальное легковесное состояние UI (текущий тенант, состояние сайдбара, тема).
- **Form State:** React Hook Form + Zod (строгая валидация схем на клиенте, шаринг схем с бекендом).
- **Complex Local State:** `useReducer` для инкапсуляции сложной логики внутри компонентов (например, канбан-доска, билдер страниц).

## 4. Архитектура компонентов (Atomic Design)

- **Атомарный дизайн:** Atoms (кнопки, инпуты) → Molecules (группы инпутов) → Organisms (таблицы с фильтрами) → Templates (раскладка страницы) → Pages.
- **Domain/Module UI:** Специфичные компоненты хранятся в модулях (например, `modules/crm/components`).
- Shared компоненты строго инкапсулированы в `packages/ui`.

## 5. Роутинг

- **React Router v7** (или TanStack Router для строгой типизации маршрутов).
- File-based routing conventions для структуры файлов (для Next.js — App Router).
- Вложенные маршруты (Nested routes) для поддержки layout-структур модулей.
- Защищенные маршруты (Guards) с проверкой аутентификации и пермиссий.
- Route-level code splitting (Lazy loading) для минимизации размера бандла.

## 6. API Client и Типизация

- Автоматическая генерация типов и клиентов из спецификации OpenAPI бекенда с помощью `openapi-typescript`.
- Единый wrapper/interceptor:
  - Автоматическое добавление токенов и заголовка `X-Tenant-ID`.
  - Механизм прозрачного token refresh (interceptors).
  - Глобальный обработчик ошибок (401, 403, 500).

## 7. Real-time обновления

- Использование `Socket.io-client` для WebSocket соединений.
- Управление соединением: автопереподключение, определение потери сети (offline/online events).
- Подписки на уровне сущностей (например, `subscribe_deal_123`) и пользователя.
- Обработчики событий инвалидируют кэш TanStack Query, вызывая прозрачное обновление UI.

## 8. Разграничение прав в UI (Permissions)

- Кастомный хук `usePermission(resource, action): boolean`.
- Компонент `<PermissionGate resource="product" action="delete"> <DeleteBtn /> </PermissionGate>` — скрывает UI-элементы, к которым нет доступа.
- Права кэшируются на клиенте и обновляются при смене роли.
- **Правило:** UI-пермиссии служат только для UX. Фактическая валидация ВСЕГДА происходит на backend.

## 9. Локализация и A11y

- **Локализация:** `i18next` + `react-i18next`. Ленивая загрузка файлов переводов. Поддержка плюрализации и форматирования чисел/дат. Готовность к RTL-интерфейсам.
- **A11y (Accessibility):** Целевой стандарт WCAG 2.1 AA.
  - Семантический HTML.
  - Управление фокусом (Focus Traps) в модальных окнах и дроверах.
  - Поддержка навигации с клавиатуры во всех компонентах `packages/ui`.
  - ARIA атрибуты.

## 10. Производительность (Performance)

- Code splitting на уровне роутов и тяжелых компонентов.
- Виртуальный скроллинг (TanStack Virtual) для больших списков и таблиц.
- Бюджет бандла: главный чанк (Main bundle) < 200KB gzipped.
- **Core Web Vitals:** LCP < 2.5s, INP < 200ms, CLS < 0.1.

## 11. Инструменты сборки (Build Tooling)

- **Vite:** Быстрый development server с HMR.
- **esbuild / Rollup:** Сборка production бандлов.
- **Линтеры:** ESLint (строгие правила) + Prettier.
- **Тестирование:** Vitest (unit/component), Playwright (E2E).

## 12. Диаграммы

### Архитектура Frontend
```mermaid
graph TD
    A[Monorepo Root] --> B[packages/ui]
    A --> C[packages/core]
    
    A --> D[apps/admin React SPA]
    A --> E[apps/storefront Next.js]
    A --> F[apps/pos React PWA]
    
    D --> B
    D --> C
    E --> B
    E --> C
    F --> B
    F --> C
```

### Поток данных (Data Flow)
```mermaid
sequenceDiagram
    participant UI as React Component
    participant RQ as TanStack Query
    participant APIClient as Generated API Client
    participant API as Backend API
    participant WS as WebSocket (Socket.io)
    
    UI->>RQ: useQuery(['deals'])
    RQ->>APIClient: fetchDeals()
    APIClient->>API: GET /api/v1/deals
    API-->>APIClient: JSON
    APIClient-->>RQ: Data
    RQ-->>UI: Render Data
    
    WS->>RQ: Event: 'deal.updated'
    RQ->>RQ: invalidateQueries(['deals'])
    RQ->>APIClient: Refetch background
    APIClient->>API: GET /api/v1/deals
    API-->>APIClient: JSON (New Data)
    APIClient-->>RQ: Update Cache
    RQ-->>UI: Transparent Re-render
```

## Metadata-Driven UI

Все формы, карточки и таблицы Business Platform строятся на основе Entity Metadata, а не хардкодятся.

### EntitySchema Hook

```typescript
// Получение схемы сущности
const { schema, isLoading } = useEntitySchema('customer');

// schema содержит:
// - fields: FieldDefinition[]
// - layout: LayoutDefinition
// - permissions: FieldPermissions

// Рендер формы на основе схемы
<DynamicForm
  entityType="customer"
  schema={schema}
  data={customerData}
  onSubmit={handleSubmit}
/>
```

### DynamicForm Component

Один универсальный компонент рендерит форму для любой сущности:

```typescript
interface DynamicFormProps {
  entityType: string;
  schema: EntitySchema;
  data?: Record<string, unknown>;
  layoutType?: 'create_form' | 'edit_form' | 'card';
  onSubmit: (values: Record<string, unknown>) => Promise<void>;
}
```

Форма:
1. Получает EntitySchema (список полей с типами)
2. Для каждого поля выбирает нужный FieldInput компонент из FieldTypeRegistry
3. Применяет conditional visibility rules (скрыть/показать поле)
4. Применяет conditional required rules
5. Применяет field-level permissions (скрыть или сделать read-only)
6. Рендерит layout (секции, вкладки, колонки)

### FieldTypeRegistry

```typescript
// Регистрация компонентов для каждого типа поля
FieldTypeRegistry.register('text', {
  InputComponent: TextInput,
  DisplayComponent: TextDisplay,
  FilterComponent: TextFilter,
  CellComponent: TextCell,
});

FieldTypeRegistry.register('select', {
  InputComponent: SelectInput,
  DisplayComponent: SelectBadge,
  FilterComponent: SelectFilter,
  CellComponent: SelectCell,
});

// Module SDK позволяет регистрировать новые типы:
FieldTypeRegistry.register('barcode', { ... });
```

### UniversalTable Component

```typescript
interface UniversalTableProps {
  entityType: string;
  viewId?: string; // загрузить конкретный saved view
}

<UniversalTable entityType="customer" />
```

Компонент:
1. Загружает EntitySchema для column selector
2. Загружает SavedView (или default view)
3. Применяет user preferences (порядок, ширина колонок)
4. Запрашивает данные с server-side filter/sort/pagination
5. Рендерит колонки через FieldTypeRegistry.CellComponent
6. Поддерживает inline editing через FieldTypeRegistry.InputComponent
7. Показывает Column Selector при нажатии «Настроить колонки»

### Schema Caching

EntitySchema кешируется в React Query с ключом `['schema', entityType, schemaVersion]`.

При изменении `X-Schema-Version` header — кеш инвалидируется, схема перезагружается.

Пользователь видит обновлённые поля без перезагрузки страницы.

### Performance: Виртуализация таблиц

Для больших списков используется `@tanstack/react-virtual`:
- Рендерятся только видимые строки (windowing)
- 10,000 строк в списке — без деградации производительности
- Column virtualization для таблиц с 50+ колонками
