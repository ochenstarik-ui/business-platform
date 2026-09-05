# Отчёт: KRONA-DEV-46 — Главный экран по макету (W-46)

- **Исполнитель:** antigravity-1
- **Ветка:** `antigravity/krona-dev-46-dashboard-screen`
- **Scope:** ТОЛЬКО `apps/admin/**` и ключи `dashboard.*` в `locales/**/common.json`.
- **Макет:** `docs/krona/mockups/dashboard-three-themes.png`
- **Compare URL:** `https://git.ochenstarik.ru/ochenstarik/business-platform/compare/main...antigravity/krona-dev-46-dashboard-screen`

---

## 1. Что сделано

1. **Интеграция с каноническими виджетами `@krona/ui` (W-45):**
   - Собственные дублирующие реализации SVG-графиков и разметки полностью удалены.
   - `KpiRow`: использует `MetricTile` из `@krona/ui` для всех 4 показателей (выручка, заказы, средний чек, новые клиенты) с передачей сумм через `MoneyValue`, процентов изменения и сравнения со вчерашним днем.
   - `RevenueChartSlot`: использует готовый `RevenueOrdersChart` из `@krona/ui`. Данные сервиса маппятся в `RevenueOrdersDataPoint`. Собственный `<svg>` удалён.
   - `KitchenStatusSlot`: использует канонический `DonutChart` из `@krona/ui` с центральным значением `25 в работе` и легендой со значениями (Новые: 5, Готовятся: 12, Готовы: 8). Собственный `<svg>` удалён.
   - `RecentOrdersCard`: использует `RecentActivityList` из `@krona/ui` для отображения 5 заказов с аватарами, суммами, типами исполнения и бейджами статусов, а также кнопкой «Все операции» (`onNavigate('orders')`).
   - `QuickActionsCard`: использует `QuickActionsGrid` из `@krona/ui` для 4 плиток быстрых действий («Новый заказ», «Добавить клиента», «Создать накладную», «Провести инвентаризацию»).

2. **Шапка, навигация и специфичные для экрана секции:**
   - `DashboardHeader`: адаптивное приветствие по времени суток («Доброе утро, {name}!», «Добрый вечер, {name}!») с именем из сессии, дата, селекторы периода («Сегодня, 4 сентября») и точки («Все точки») на базе `Select` из `@krona/ui`.
   - `BranchMetricsCard`: показатели по точкам Горский 1/1 и Красный пр-т 186а с суммами, числом заказов и процентами динамики.
   - `NotificationsCard`: 4 категории уведомлений со счётчиками.
   - Интеграция в `RouteView.tsx`: маршрут `dashboard` рендерит `DashboardScreen` с адаптивной сеткой и обработкой состояний.

3. **Локализация (`locales/ru/common.json`, `locales/en/common.json`):**
   - Устранены конфликты и встречные ключи: использованы существующие ключи `dashboard.metrics.*`, `dashboard.charts.*`, `dashboard.recent.*`, `dashboard.quickActions.*`, `dashboard.states.*` из `@krona/ui` (W-45).
   - Сохранены экранные ключи `dashboard.greeting.*`, `dashboard.period.*`, `dashboard.branch.*`, `dashboard.branches.*`, `dashboard.notifications.*`, `dashboard.orders.*`.

4. **Тестирование (`apps/admin/tests/DashboardScreen.test.tsx`):**
   - 21 Vitest-тест: убраны проверки внутренних SVG-путей (зона ответственности виджетов `@krona/ui`), проверяется корректная передача данных виджетам, фильтры, навигация, доступность и платформенные инварианты.

---

## 2. Сравнение с макетом

- **Макет `docs/krona/mockups/dashboard-three-themes.png` полностью реализован:**
  - Приветствие, подзаголовок, селекторы периода и точек совпадают 1:1.
  - 4 плитки KPI с суммами в ₽, трендами со стрелками и сравнением со вчерашним днём отображаются через `MetricTile`.
  - Двухосевой график выручки и заказов с временной сеткой и легендой отображается через `RevenueOrdersChart`.
  - Статус кухни с числом `25` («в работе») в центре и сегментами статусов отображается через `DonutChart`.
  - 5 последних заказов отображаются через `RecentActivityList`.
  - 4 быстрых действия отображаются через `QuickActionsGrid`.
  - Показатели по точкам и уведомления отображаются в адаптивных карточках.

---

## 3. Список созданных и изменённых файлов

### Созданные:
- `apps/admin/src/dashboard/types.ts`
- `apps/admin/src/dashboard/dashboard-service.ts`
- `apps/admin/src/dashboard/components/DashboardHeader.tsx`
- `apps/admin/src/dashboard/components/KpiRow.tsx`
- `apps/admin/src/dashboard/components/RevenueChartSlot.tsx`
- `apps/admin/src/dashboard/components/KitchenStatusSlot.tsx`
- `apps/admin/src/dashboard/components/RecentOrdersCard.tsx`
- `apps/admin/src/dashboard/components/QuickActionsCard.tsx`
- `apps/admin/src/dashboard/components/BranchMetricsCard.tsx`
- `apps/admin/src/dashboard/components/NotificationsCard.tsx`
- `apps/admin/src/dashboard/DashboardScreen.tsx`
- `apps/admin/src/dashboard/index.ts`
- `apps/admin/tests/DashboardScreen.test.tsx`
- `agents/antigravity/done/KRONA-DEV-46-dashboard-screen.md`

### Изменённые:
- `apps/admin/src/components/RouteView.tsx`
- `apps/admin/src/index.ts`
- `locales/ru/common.json`
- `locales/en/common.json`
- `agents/assignments.yaml`

---

## 4. Проверка критических инвариантов

1. **Инвариант 1 (0 кириллических символов в `apps/admin/src/**/*.tsx`):**
   ```bash
   git grep -nIE "[а-яё]" -- "apps/admin/src/*.tsx" "apps/admin/src/**/*.tsx"
   ```
   **Результат:** 0 совпадений. Все тексты выводятся строго через `t(...)`.

2. **Инвариант 2 (0 вызовов Web Storage):**
   ```bash
   git grep -nIE "localStorage|sessionStorage" -- "apps/admin/src/dashboard"
   ```
   **Результат:** 0 совпадений.

3. **Инвариант 3 (Границы модулей):**
   Пакеты `packages/**` и `apps/api/**` не модифицировались. Виджеты используются через публичный экспорт `@krona/ui`.

4. **Инвариант 4 (Детерминированные проверки `npm run check`):**
   - `node scripts/check-docs.mjs` — PASS
   - `node scripts/tasks.mjs validate` — PASS (доска согласована, 108 задач в плане, 44 записи)
   - `redocly lint api/openapi.yaml` — PASS
   - `eslint .` — PASS (0 errors, 0 warnings)
   - `vitest run tests/boundaries.test.ts` — PASS (4 tests)
   - `tsc --build` — PASS
   - `turbo run build` — PASS (15 packages)
   - `vitest run` — PASS (42 test files, 578 tests)
