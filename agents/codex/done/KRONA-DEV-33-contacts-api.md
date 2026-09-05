# Отчёт: KRONA-DEV-33 — Контакты: настоящий API вместо моков (W-33)

- **Задание:** `../inbox/KRONA-DEV-33-contacts-api.md`
- **Агент:** `codex-2`
- **Дата:** 2026-09-05
- **Ветка:** `codex/krona-dev-33-contacts-api`
- **Сравнение:** `https://git.ochenstarik.ru/ochenstarik/business-platform/compare/main...codex/krona-dev-33-contacts-api`

## Что сделано

1. Новая обратимая миграция `202609050005_contacts` создаёт tenant-scoped
   таблицу `contacts`: ULID, связь с компанией, имя, фамилия, email, телефон,
   JSONB-поля, timestamps и soft delete. Для таблицы включены `ENABLE/FORCE ROW
   LEVEL SECURITY`; активные email и телефон уникальны внутри tenant.
2. Реализован `ContactsService` с созданием, чтением, полным изменением и мягким
   удалением. `contacts:read` и `contacts:write` проверяются до открытия
   соединения; отсутствие права и отсутствие объекта дают один `NotFoundError`.
3. Список возвращается внутренним `Page<Contact>`. Курсор создаётся и проверяется
   функциями `encodeCursor`/`decodeCursor` из `@krona/core` и подписывается HMAC с
   отдельным `CONTACT_CURSOR_SECRET`. Поддержаны keyset-переходы и при сортировке
   не по ULID: значение позиции берётся у подписанного ID курсора.
4. Сортировка и один структурированный фильтр собираются через `SortSpec` и
   `FilterSpec` из `@krona/core`. До построения SQL поле сверяется с явным белым
   списком: `id`, `company_id`, `first_name`, `last_name`, `email`, `phone`,
   `created_at`, `updated_at`. Текстовый `query` ищет по имени, email и телефону.
5. Добавлены защищённые HTTP-маршруты `GET/POST /contacts` и
   `GET/PATCH/DELETE /contacts/{contactId}`. Объекты `Contact` в ответах совпадают
   с полями OpenAPI; одиночные ответы и список используют предусмотренные
   контрактом envelope-поля `data` и `meta`.
6. Создание, изменение и удаление идут через `AuthorizedActionExecutor`; бизнес-
   изменение и `contact.created`/`contact.updated`/`contact.deleted` попадают в
   одну транзакцию с записью `audit_log`.
7. Добавлены unit/HTTP-тесты границы страницы, HMAC-подделки, белого списка,
   ранней проверки прав и совместного отката контакта с аудитом. Живой isolation-
   тест теперь проверяет `contacts` у двух tenant и fail-closed без контекста.

## Требуемые ответы ошибок

- Подделанный курсор возвращает HTTP 422 с `code: VALIDATION_ERROR` и
  `details.reason: forged_cursor`; соединение с БД не открывается.
- Поле сортировки вне белого списка возвращает HTTP 422 с
  `code: VALIDATION_ERROR`, `details.field: sort` и
  `details.reason: field_not_allowed`; запрос списка и БД не вызываются.

## Как проверено

- После rebase на `origin/main` команда
  `npm run lint && npm run typecheck && npm test && npm run build` завершилась с
  exit code 0: 397/397 тестов и 15/15 собранных пакетов.
- `npm run test --workspace @krona/api` — exit code 0, 32/32 теста.
- Docker-сборка API — exit code 0; тем самым проверена отдельная контейнерная
  компиляция `@krona/core` и API.
- Миграции `001`–`005`, rollback `005` и повторный up `005` выполнены на чистом
  временном PostgreSQL 17 с `ON_ERROR_STOP=1` — exit code 0.
- На PostgreSQL 17 под ролью `krona_app` проверены RLS двух tenant, отсутствие
  строк без request context, CRUD, soft delete, произвольная разрешённая
  сортировка с курсором и транзакционные записи аудита — exit code 0.
- `npm install`, `npm run tasks validate` и `git diff --check` — exit code 0.
- Общий `npm run check` остановился на существующих устаревших метаданных
  `VALIDATION-REPORT.md`; валидатор требует `npm run check:docs -- --write-stats`.
  Файл находится вне границ W-33 и не изменялся.

## Расхождения контракта, требующие решения владельца

1. `GET /contacts` в OpenAPI описывает offset-параметры `page`/`per_page` и
   `ListMeta`, но W-33 требует cursor pagination. Реализация сохраняет
   `per_page`, отклоняет `page > 1`, добавляет `cursor`, `limit`, `sort`,
   `direction`, `filter_*` и метаданные `next_cursor`/`has_more`. Эти элементы
   нельзя документировать без разрешённой заданием правки `api/openapi.yaml`.
2. Текущий `@krona/contracts` описывает старый `ContactDto` с единым `name`, а
   OpenAPI — `first_name`/`last_name`, `company_id`, `phone`, `custom_fields` и
   timestamps. Подключение Admin SPA потребует обновления генерируемого контракта
   или адаптера в отдельной задаче; файлы вне `apps/api/**` не менялись.
3. Таблицы компаний пока нет. `company_id` валидируется как ULID и изолирован
   tenant-контекстом, но внешний ключ появится только вместе с нормативной
   сущностью компаний, чтобы W-33 не расширяла объём Pilot 1 попутно.

## Pull request

Ветка опубликована. Автоматически открыть PR не удалось: `gh` не авторизован для
Forgejo, отдельного Forgejo CLI нет, а доступная браузерная сессия не авторизована
и возвращает 404 для приватного репозитория. По `agents/CRON-AUTONOMY.md`
опубликованная ветка, отчёт и `in_review` достаточны для приёмки ревьюером.
Самостоятельного merge не выполнялось.

## Вопросы к приёмке

Нужно решение владельца по трём контрактным расхождениям выше; реализация
OpenAPI-файл не изменяет.
