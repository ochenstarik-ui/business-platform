# Отчёт: KRONA-DEV-49 — Раздел «Компании» (W-49)

- **Исполнитель:** antigravity-1
- **Ветка:** `antigravity/krona-dev-49-companies-screens`
- **Scope:** ТОЛЬКО `apps/admin/**` и ключи `crm.companies.*`, `crm.tabs.*` в `locales/**/crm.json`.
- **Compare URL:** `https://git.ochenstarik.ru/ochenstarik/business-platform/compare/main...antigravity/krona-dev-49-companies-screens`

---

## 1. Что сделано

1. **Экран списка компаний (`CompaniesScreen`):**
   - Таблица на базе `DataTable` из `@krona/ui` с колонками: Название компании, ИНН / налоговый номер (или «—»), Телефон (или «—»), Email (или «—»), Дата создания (форматированная через `formatDate`).
   - Поиск с debounce (300 мс) по наименованию компании и ИНН через `Input` из `@krona/ui`.
   - Курсорная пагинация (`nextCursor`, `hasMore`, `onLoadMore`, `isFetchingNextPage`).
   - Синхронизация с URL Hash: параметры поиска, сортировки, пагинации и вкладки сохраняются в `#crm?tab=companies&q=...&sort=name&dir=asc` и восстанавливаются при перезагрузке страницы. В `localStorage`/`sessionStorage` ничего не сохраняется.
   - Вкладки CRM («Контакты» и «Компании») на базе `Tabs` из `@krona/ui` со счётчиками.

2. **Карточка компании (`CompanyCard`):**
   - **Режим просмотра (View mode):**
     - Основные реквизиты: Наименование, ИНН, Телефон, Email, Адрес, Произвольные поля (`custom_fields`), даты создания и обновления.
     - Кнопки: «Редактировать», «Удалить компанию», «Назад к списку».
   - **Режим редактирования (Edit mode):**
     - Форма на базе `useForm` из `@krona/ui` с полями `name`, `tax_number`, `phone`, `email`, `address`.
     - Клиентская валидация до отправки (наименование обязательно).
     - Блокировка повторной отправки формы (`isSubmitting` отключает кнопки и поля).
     - Маппинг серверных ошибок по машинным кодам.
   - **Защита от потери несохранённых изменений (`isDirty`):**
     - При попытке покинуть грязную форму (навигация, назад, смена вкладки/хэша) открывается модальное окно `Modal` из `@krona/ui` с предупреждением и выбором «Остаться» / «Покинуть».
     - Защита `beforeunload` на окне браузера.
   - **Связанные контакты компании:**
     - Вложенный список контактов с курсорной пагинацией внутри карточки компании.
     - Диалог привязки контакта: поиск и выбор контакта для привязки к компании.
     - Диалог отвязки контакта: модальное подтверждение снятия связи.
     - Отвязка контакта снимает связь `company_id`, не удаляя сам контакт из системы.

3. **Что видит пользователь при попытке удалить компанию со связанными контактами:**
   - Если бэкенд возвращает конфликт 409 (`contacts_linked`), клиент перехватывает ошибку (`CompanyHasContactsError`).
   - Пользователю выводится понятное человеческое модальное окно **БЕЗ технических кодов и терминов** («contacts_linked», «409»):
     - **Заголовок:** «Нельзя удалить компанию» / «Cannot delete company».
     - **Текст сообщения:** «У компании есть привязанные контакты. Сначала отвяжите или перенесите контакты, затем повторите удаление компании.» / «This company has linked contacts. Please unlink or transfer the contacts first, then try deleting the company again.»
     - **Действия:**
       - Кнопка «Понятно» (закрывает диалог).
       - Кнопка прямого действия **«К контактам компании»** / **«View linked contacts»**, которая автоматически плавно скроллит страницу к секции привязанных контактов (`#company-contacts-section`) и фокусирует её, позволяя оператору сразу отвязать контакты.

4. **Карточка контакта (`ContactCard`):**
   - В карточке контакта отображается наименование связанной компании со ссылкой на неё.
   - Доступно действие отвязки от компании с модальным подтверждением.

5. **Локализация (`locales/ru/crm.json`, `locales/en/crm.json`):**
   - Добавлены все ключи для вкладок CRM (`crm.tabs.contacts`, `crm.tabs.companies`).
   - Добавлены все ключи для компаний (`crm.companies.*`): колонки, действия, валидация, пустые состояния, диалоги привязки/отвязки, модалка блокировки удаления.

6. **Тестирование:**
   - Созданы `apps/admin/tests/CompaniesScreen.test.tsx` (17 тестов) и `apps/admin/tests/CompanyCard.test.tsx` (16 тестов).
   - Все 46 файлов тестов монорепозитория (628 тестов) завершаются успешно (100% green).

---

## 2. Список созданных и изменённых файлов

### Созданные:
- `apps/admin/src/crm/companies-api-client.ts`
- `apps/admin/src/crm/CompaniesScreen.tsx`
- `apps/admin/src/crm/CompanyCard.tsx`
- `apps/admin/src/crm/index.ts`
- `apps/admin/tests/CompaniesScreen.test.tsx`
- `apps/admin/tests/CompanyCard.test.tsx`
- `agents/antigravity/done/KRONA-DEV-49-companies-screens.md`

### Изменённые:
- `apps/admin/src/crm/ContactsScreen.tsx`
- `apps/admin/src/crm/ContactCard.tsx`
- `apps/admin/src/index.ts`
- `locales/ru/crm.json`
- `locales/en/crm.json`
- `agents/assignments.yaml`

---

## 3. Проверка критических инвариантов

1. **Инвариант 1 (0 кириллических символов в `apps/admin/src/**/*.tsx`):**
   ```bash
   git grep -nIE "[а-яё]" -- "apps/admin/src/*.tsx" "apps/admin/src/**/*.tsx"
   ```
   **Результат:** 0 совпадений. Все тексты выводятся строго через `t('crm:...')`.

2. **Инвариант 2 (0 вызовов Web Storage):**
   ```bash
   git grep -nIE "localStorage|sessionStorage" -- "apps/admin/src/crm"
   ```
   **Результат:** 0 совпадений. Все параметры живут в URL hash query.

3. **Инвариант 3 (Границы модулей):**
   Пакеты `packages/**` и `apps/api/**` не модифицировались.

4. **Инвариант 4 (Детерминированные проверки):**
   - `node scripts/check-docs.mjs` — PASS (230 Markdown-файлов, замечаний нет)
   - `node scripts/tasks.mjs validate` — PASS (доска согласована)
   - `npx eslint .` — PASS (0 errors, 0 warnings)
   - `npx vitest run tests/boundaries.test.ts` — PASS (4 tests)
   - `npm run typecheck` — PASS
   - `npm run build` — PASS (15 packages)
   - `npx vitest run` — PASS (46 test files, 628 tests)
