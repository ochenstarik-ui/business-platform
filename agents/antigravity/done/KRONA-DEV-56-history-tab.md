# Отчёт: KRONA-DEV-56 — Вкладка истории в карточках CRM (W-56)

- **Исполнитель:** antigravity-1
- **Ветка:** `antigravity/krona-dev-56-history-tab`
- **Scope:** ТОЛЬКО `apps/admin/**` и ключи `tabs.*` / `history.*` в `locales/**/crm.json`.
- **Compare URL:** `https://git.ochenstarik.ru/ochenstarik/business-platform/compare/main...antigravity/krona-dev-56-history-tab`

---

## 1. Что сделано

1. **Вкладки в карточках контакта и компании:**
   - В `ContactCard` и `CompanyCard` интегрирован компонент `Tabs` из `@krona/ui`.
   - В `ContactCard` организованы 2 вкладки:
     - «Основное» (`details`, `crm:tabs.details`): существующее содержимое карточки (просмотр и редактирование реквизитов контакта, блок связанной компании, защита от потери несохранённых изменений `beforeunload` / `Modal`).
     - «История изменений» (`history`, `crm:tabs.history`): лента аудита изменений полей контакта.
   - В `CompanyCard` организованы 3 вкладки:
     - «Основное» (`details`, `crm:tabs.details`): форма просмотра и редактирования реквизитов компании, дополнительные поля.
     - «Связанные контакты» (`contacts`, `crm:companies.contactsSection.title`): таблица привязанных контактов с действиями привязки и отвязки.
     - «История изменений» (`history`, `crm:tabs.history`): лента аудита изменений полей компании.

2. **Получение данных из реального API (`GET /contacts/{id}/history` и `GET /companies/{id}/history`):**
   - В `ContactsApiClient` добавлен метод `getContactHistory(id, params)`.
   - В `CompaniesApiClient` добавлен метод `getCompanyHistory(id, params)`.
   - Серверный API (W-11) отдаёт данные, предварительно сложенные в хронологическую последовательность изменений полей (`FieldHistoryEntry[]`). Клиент не выполняет повторную свёртку, а напрямую передаёт их в канонический компонент `HistoryTimeline` из `@krona/ui`.
   - Встроены моковые данные и поддержка мок-фоллбэка для сред разработки и изолированных модульных тестов без запущенного бэкенда.

3. **Курсорная пагинация старых записей:**
   - Ответ API возвращает `meta: { request_id, next_cursor, has_more }`.
   - Непрозрачный курсор передаётся в следующий запрос через параметр `cursor` без изменений и разбора.
   - `HistoryTimeline` принимает `hasMore`, `isLoadingMore` и обратный вызов `onLoadMore`.
   - При подгрузке старых записей новые элементы добавляются в конец существующего списка без мерцания и без затирания уже отображаемых данных.
   - В случае ошибки догрузки выводится сообщение об ошибке, а уже загруженная история сохраняется.

4. **Как таб получает tenant-контекст запроса:**
   - Клиенты `ContactsApiClient` и `CompaniesApiClient` при инициализации получают функцию доступа к токену (`getAccessToken: () => auth.tokens.accessToken`).
   - Метод `getHeaders()` автоматически подставляет заголовок `Authorization: Bearer <accessToken>`.
   - На стороне `apps/api` (W-11) эндпоинты `/contacts/:id/history` и `/companies/:id/history` проверяют права доступа `READ_HISTORY` и извлекают `tenant_id` из контекста аутентифицированного запроса (`getRequestContext()`).
   - Запрос к `audit_log` в `HistoryService.list` выполняется со строгой изоляцией по тенанту:
     `WHERE tenant_id = $1 AND target_type = $2 AND target_id = $3`.
   - Никаких ручных манипуляций с заголовками тенанта или подстановки в URL на фронтенде не требуется — изоляция обеспечивается существующим защищённым контекстом сессии.

5. **Что показывает вкладка на сущности без истории:**
   - Если у сущности нет зафиксированных изменений (`entries.length === 0`), `HistoryTimeline` отображает канонический компонент `EmptyState` с локализованными ключами:
     - Заголовок: `crm:history.emptyTitle` / `history.empty.title` (*«История пуста»* / *«History is empty»*).
     - Описание: `crm:history.emptyDescription` / `history.empty.description` (*«Пока нет зафиксированных изменений для этой записи»* / *«No changes recorded for this item yet»*).
   - Белый экран полностью исключён.

6. **Что показывает вкладка на записи со скрытым полем (redacted):**
   - Для чувствительных полей (например, `tax_number`, `email`, `phone`, `custom_fields` в соответствии с политикой безопасности W-11/W-47) сервер возвращает присутствие со значением `{ kind: 'redacted' }`.
   - Компонент `HistoryTimeline` (через функцию `detectChangeKind`) распознаёт `kind === 'redacted'` и рендерит:
     - Специальный бэйдж: `history.badges.redacted` (*«Скрыто»*).
     - Сообщение политики безопасности: `history.redacted.reason` (*«Чувствительные данные защищены политикой безопасности»*).
     - Текст доступности: `history.a11y.diffRedacted`.
   - Значения полей не отображаются и не утекают в DOM или атрибуты.

7. **Локализация:**
   - В `locales/ru/crm.json` и `locales/en/crm.json` строго симметрично добавлены ключи:
     - `tabs.details`, `tabs.history`
     - `history.title`, `history.emptyTitle`, `history.emptyDescription`
     - `history.fieldLabels.*` (маппинг системных полей `name`, `first_name`, `last_name`, `email`, `phone`, `company`, `company_id`, `tax_number`, `custom_fields` в человекочитаемые подписи).

---

## 2. Список созданных и изменённых файлов

### Изменённые:
- `apps/admin/src/crm/ContactCard.tsx` — интеграция вкладок `Tabs`, загрузка истории контакта, рендеринг `HistoryTimeline`, курсорная пагинация, пропсы `initialTab` и `initialHistory`.
- `apps/admin/src/crm/CompanyCard.tsx` — интеграция вкладок `Tabs` (3 вкладки: реквизиты, связанные контакты, история), загрузка истории компании, рендеринг `HistoryTimeline`.
- `apps/admin/src/crm/contacts-api-client.ts` — метод `getContactHistory`, mock-данные и mock-fallback, типизация.
- `apps/admin/src/crm/companies-api-client.ts` — метод `getCompanyHistory`, mock-данные и mock-fallback, типизация.
- `apps/admin/src/crm/index.ts` — реэкспорт моковых данных истории.
- `apps/admin/src/index.ts` — реэкспорт моковых данных истории.
- `locales/ru/crm.json` — ключи `tabs.details`, `tabs.history`, блок `history.*`.
- `locales/en/crm.json` — зеркальные ключи `tabs.details`, `tabs.history`, блок `history.*`.

### Созданные:
- `apps/admin/tests/HistoryTab.test.tsx` — 15 модульных тестов на вкладку истории, пагинацию, empty state, redacted fields, отсутствие кириллицы в TSX и чистоту Web Storage.
- `agents/antigravity/done/KRONA-DEV-56-history-tab.md` — этот отчёт.

---

## 3. Проверки и верификация

1. `node scripts/check-locales.mjs` — **PASS** (`OK: locales parity, 14 файлов, замечаний нет`).
2. `npm run lint` (`eslint .`) — **PASS** (0 предупреждений, 0 ошибок).
3. `npm run typecheck` (`tsc --build`) — **PASS** (код 0).
4. `npm test` (`vitest run`) — **PASS** (56 тестовых файлов, 755 тестов пройдено).
5. `npm run build` (`turbo run build`) — **PASS** (15 пакетов собрано успешно).
6. Кириллица в `apps/admin/src/**/*.tsx`: **PASS** (0 совпадений по `[\u0400-\u04FF]`).
7. `localStorage` / `sessionStorage` в `apps/admin/src/crm`: **PASS** (0 совпадений).
8. Форматирование: строго LF, кодировка UTF-8 без BOM.
