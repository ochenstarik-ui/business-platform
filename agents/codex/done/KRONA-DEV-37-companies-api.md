# KRONA-DEV-37 — Компании и связь с контактами (W-37)

Статус: `in_review`

- Ветка: `codex/krona-dev-37-companies-api`
- Коммиты реализации: `f1d1275`, `6af10ea`
- Сравнение: <https://git.ochenstarik.ru/ochenstarik/business-platform/compare/main...codex/krona-dev-37-companies-api>

## Что сделано

1. Добавлена миграция `202609050006_companies` с таблицей `companies`: ULID в
   `VARCHAR(26)`, `tenant_id`, RLS + `FORCE`, soft delete, отметки времени,
   `name`, `tax_number` и объект `custom_fields`.
2. На `contacts` добавлен составной внешний ключ
   `(tenant_id, company_id) -> companies(tenant_id, id)`. Сервис контактов
   проверяет активную компанию под блокировкой `FOR KEY SHARE`, а FK сохраняет
   межтенантный инвариант даже при ошибке прикладного кода.
3. Реализованы permission-gated CRUD компаний, cursor pagination, поиск,
   whitelisted sort/filter и аудит create/update/delete в транзакции изменения.
4. Добавлен `GET /companies/:id/contacts` с той же HMAC-sealed cursor-механикой,
   что у общего списка контактов. Якорь курсора дополнительно ограничен компанией.
5. Добавлен отдельный `COMPANY_CURSOR_SECRET` в пример окружения и Docker Compose.
6. Добавлены unit/HTTP/live-DB проверки компаний, поддельного курсора, связи
   контакта с компанией, межтенантного FK и поведения удаления.

## Решение по удалению компании

Soft delete компании с активными контактами запрещён с `409 Conflict` и причиной
`contacts_linked`. Клиент должен сначала явно перенести или отвязать контакты.
Так связь не исчезает молча, контактные данные не удаляются каскадно, а намерение
пользователя остаётся проверяемым. Удаление и новая привязка сериализуются через
блокировку строки компании, поэтому конкурентный запрос не создаёт контакт,
ссылающийся на уже удалённую компанию.

## Проверка

- `npm install` — выполнено; lock-файл не изменился.
- `npm run lint` — успешно.
- `npm run typecheck` — успешно.
- `npm test` — 40 файлов, 530/530 тестов успешно.
- `npm run build` — 15/15 workspace-сборок успешно.
- `npm run test --workspace @krona/api` — 11 файлов, 41/41 тест успешно.
- Docker image `apps/api/Dockerfile` — успешно собран.
- PostgreSQL 17: миграции 001–006 применены; миграция 006 успешно откатилась и
  применилась повторно; живой isolation test подтвердил RLS компаний, отсутствие
  строк без tenant context, отказ межтенантной связи, конфликт удаления связанной
  компании и append-only audit.
- `npm run check` останавливается на существующем сгенерированном
  `VALIDATION-REPORT.md`: метаданные комплекта устарели и требуют
  `npm run check:docs -- --write-stats`. Файл вне границ W-37 не изменялся;
  остальные обязательные проверки запущены отдельно и прошли.

## Расхождения с `api/openapi.yaml`

Файл прочитан и не изменён по условию задания. В текущем контракте описаны только
`GET/POST /companies` и offset-параметры `page`/`per_page`. Реализация W-37 также
требует и предоставляет cursor-параметры, `GET/PATCH/DELETE /companies/:id` и
`GET /companies/:id/contacts`; этих операций и параметров в OpenAPI пока нет.

## Не затронуто

- `api/openapi.yaml` не изменялся.
- Чужая ветка `qwen-local/krona-dev-37-companies-api` и посторонний каталог
  `new_ideas/` не использовались и не изменялись.
