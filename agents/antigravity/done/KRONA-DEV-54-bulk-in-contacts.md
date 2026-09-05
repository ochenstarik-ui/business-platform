# Отчёт: KRONA-DEV-54 — Массовые операции на экранах (W-54)

- **Исполнитель:** antigravity-1
- **Ветка:** `antigravity/krona-dev-54-bulk-in-contacts`
- **Scope:** ТОЛЬКО `apps/admin/**` и ключи `crm.*` в `locales/**/crm.json`.
- **Compare URL:** `https://git.ochenstarik.ru/ochenstarik/business-platform/compare/main...antigravity/krona-dev-54-bulk-in-contacts`

---

## 1. Что сделано

1. **Интеграция панели массовых операций (`BulkActionBar`) в экраны CRM:**
   - В экраны `ContactsScreen` и `CompaniesScreen` внедрены компоненты дизайн-системы `@krona/ui`: `BulkActionBar`, `useBulkSelection`, сопутствующие типы.
   - Таблицы `DataTable` переведены в режим множественного выбора: `selectable={true}`, `selectedRowIds={selectedIds}`, `onSelectionChange`, `getRowId={(row) => row.id}`.
   - Панель `BulkActionBar` размещена над таблицей и отображается при наличии выбранных строк.
   - Настроена деструктивная операция массового удаления контактов и компаний с подтверждением через встроенный `ConfirmDialog` из `@krona/ui`.
   - В цикле массового удаления обеспечена поддержка прерывания пользователем через `AbortSignal` (`context.signal.aborted`) и трансляции прогресса через `context.reportProgress`.

2. **Как пользователь видит разницу между «все на странице» и «все по фильтру»:**
   - **При выборе строк на текущей странице (или через чекбокс в шапке таблицы):**
     - Устанавливается масштаб `scope: 'page'`.
     - Панель `BulkActionBar` отображает сводку: `t('bulk.selectedOnPage', { count })` (*«Выбрано на странице: {count}»*).
     - Если общее количество записей по фильтру превышает размер страницы (`totalFilteredCount > pageCount`), в левой части панели появляется кнопка переключения: `t('bulk.selectAllFiltered', { total })` (*«Выбрать все {total} по текущему фильтру»*).
   - **При переключении на выбор по фильтру:**
     - Масштаб переключается на `scope: 'filtered'`.
     - Панель `BulkActionBar` отображает явное подтверждение: `t('bulk.selectedAllFiltered', { total })` (*«Выбраны все {total} по текущему фильтру.»*).
   - **В диалоге подтверждения разрушительного действия (`ConfirmDialog`):**
     - Текст диалога явно включает `scopeText` и количество:
       - Для страниц: *«Вы уверены, что хотите удалить {count} на этой странице без возможности восстановления?»* (`bulk.scopePage`).
       - Для фильтра: *«Вы уверены, что хотите удалить {total} по текущему фильтру без возможности восстановления?»* (`bulk.scopeFiltered`).
     - Это полностью исключает случайное удаление элементов вне видимой страницы.

3. **Что происходит при частичном отказе:**
   - При возникновении ошибки на отдельных элементах операция не прерывается фатально: успешные операции учитываются в `succeeded`, ошибочные — в `failed`, с сохранением их ID в `failedIds` и описания причины в `errors`.
   - **Для компаний со связанными контактами:** ошибка 409 Conflict (`CompanyHasContactsError` / `contacts_linked`) перехватывается и выводится в понятном человеку виде `t('companies.card.deleteBlockedMessage')` (*«К компании привязаны активные контакты. Сначала отвяжите или перенесите контакты компании, чтобы её удалить.»*) без утечки технических кодов в интерфейс.
   - **Модальное окно результатов (`BulkResultModal`):**
     - Открывается автоматически при наличии ошибок (`result.failed > 0`).
     - Показывает сводные плашки успешных и неудавшихся записей.
     - Отображает таблицу с идентификаторами записей и человекочитаемой причиной отказа.
     - Предоставляет кнопку прямого действия *«Повторить для неудавшихся ({count})»* (`onRetryFailed`), которая запускает повторную операцию строго для `failedIds`.
   - **Сохранение выборки на экране:**
     - Успешно удалённые сущности сразу исключаются из локального стейта таблицы.
     - Неудавшиеся сущности сохраняются в выборке (`setSelectedIds(new Set(result.failedIds))`), поэтому они остаются отмеченными чекбоксами в таблице для дальнейшей работы оператора.

4. **Локализация:**
   - Подписи массовых действий используют существующие ключи `bulk.*` из `locales/**/common.json`.
   - В `locales/**/crm.json` добавлены ключи для успешных операций удаления компаний.

---

## 2. Список созданных и изменённых файлов

### Изменённые:
- `apps/admin/src/crm/ContactsScreen.tsx`
- `apps/admin/src/crm/CompaniesScreen.tsx`
- `locales/ru/crm.json`
- `locales/en/crm.json`
- `agents/assignments.yaml`

### Созданные:
- `apps/admin/tests/BulkActions.test.tsx`
- `agents/antigravity/done/KRONA-DEV-54-bulk-in-contacts.md`

---

## 3. Проверка критических инвариантов

1. **Инвариант 1 (0 кириллических символов в `apps/admin/src/**/*.tsx`):**
   ```bash
   git grep -nIE "[а-яё]" -- "apps/admin/src/*.tsx" "apps/admin/src/**/*.tsx"
   ```
   **Результат:** 0 совпадений. Все строки берутся через `t(...)`.

2. **Инвариант 2 (0 вызовов Web Storage):**
   ```bash
   git grep -nIE "localStorage|sessionStorage" -- "apps/admin/src/crm"
   ```
   **Результат:** 0 совпадений.

3. **Инвариант 3 (Границы монорепозитория):**
   Пакеты `packages/**` и `apps/api/**` не модифицировались. Компоненты использованы строго из `@krona/ui`.

4. **Инвариант 4 (Детерминированные проверки):**
   - `node scripts/check-docs.mjs` — PASS (236 Markdown-файлов, замечаний нет)
   - `node scripts/tasks.mjs validate` — PASS (доска согласована, 117 задач в плане, 53 записи)
   - `npx eslint .` — PASS (0 errors, 0 warnings)
   - `npm run typecheck` — PASS
   - `npm run build` — PASS (15 packages)
   - `npx vitest run apps/admin/tests/BulkActions.test.tsx` — PASS (17 tests)
   - `npx vitest run tests/boundaries.test.ts` — PASS (4 tests)
