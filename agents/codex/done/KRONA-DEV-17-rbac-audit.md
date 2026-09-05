# Отчёт: KRONA-DEV-17 — Проверка прав и журнал действий (W-17)

- **Задание:** `../inbox/KRONA-DEV-17-rbac-audit.md`
- **Агент:** `codex-2`
- **Дата:** 2026-09-05
- **Ветка:** `codex/krona-dev-17-rbac-audit`
- **PR:** https://git.ochenstarik.ru/ochenstarik/business-platform/pulls/21

## Что сделано

1. `apps/api/src/authorization.ts` проверяет `ActorContext` и
   `PermissionRequirement` через `hasPermission` из `@krona/core`. Своя модель
   прав не создавалась. При отсутствии права guard бросает тот же `NotFoundError`,
   который используется для отсутствующего объекта, до открытия транзакции
   бизнес-действия.
2. `apps/api/src/audit.ts` добавляет `AuthorizedActionExecutor`: после проверки
   права он выполняет изменение и добавляет запись аудита в одной транзакции.
   Запись содержит арендатора, пользователя, действие, тип и ULID цели,
   `request_id`; время фиксирует PostgreSQL через `CURRENT_TIMESTAMP`.
3. `DELETE /sessions/current` теперь требует `session:revoke`, отзывает сессию и
   пишет `session.revoked` атомарно. `GET /context` требует `context:read`.
   Явные запреты сохраняются в сессии как `denied_permissions` и перекрывают
   разрешения по правилам `@krona/core`.
4. Новая миграция `202609050003_rbac_audit` создаёт tenant-scoped `audit_log`,
   включает `ENABLE/FORCE ROW LEVEL SECURITY`, даёт `krona_app` только
   `SELECT/INSERT` и явно запрещает `UPDATE/DELETE/TRUNCATE`.
5. HTTP-ответ для отсутствующего права: `404` и
   `{"status":"not_found"}`. Неизвестный/отсутствующий ресурс возвращает ровно
   тот же статус и тело, поэтому ответ не раскрывает существование объекта.
6. Добавлены unit- и интеграционные проверки: разрешение, отсутствие права,
   deny-overrides-allow, rollback при ошибке аудита, одинаковый HTTP-ответ,
   межтенантная RLS-изоляция, rollback записи и append-only права роли.
7. Некритичное замечание по runtime устранено: тест сверяет общие build-зависимости
   отдельного runtime lock с корневым workspace lock. Найденный разъезд
   `@types/node` исправлен (`22.20.1`). Dockerfile собирает `@krona/core` прямо из
   workspace source и кладёт скомпилированный пакет в production-образ.

## Как проверено

- `npm run lint && npm run typecheck && npm test && npm run build` — exit code 0;
  lint и typecheck без ошибок, 173/173 теста, 15/15 пакетов собрано до rebase.
- После rebase на `origin/main` команда `npm run check` повторена — exit code 0:
  205 Markdown-файлов без замечаний, доска согласована (85 задач, 21 запись),
  OpenAPI валиден, boundaries 4/4, 184/184 теста, сборка 15/15.
- В отдельном Docker Compose project применены миграции `001`, `002`, `003`,
  затем выполнен `node apps/api/dist/db/isolation-test.js` — exit code 0:
  `User and append-only audit RLS isolation verified under krona_app without
  application WHERE filters`.
- Production Docker image собран успешно; тестовые контейнер, network и volume
  после проверки удалены.

Промежуточные неуспешные проверки также учтены: первый typecheck в новом worktree
остановился с `tsc: not found` до `npm install`; первая Docker-сборка выявила
`TS6059` для workspace-импорта `@krona/core`. После добавления отдельной
Docker-конфигурации core обе проверки повторены успешно.

## Что не сделано

Всё требуемое по заданию выполнено. Существующие миграции не переписывались,
изменений прикладного кода вне `apps/api/**` нет.

## Замечено рядом

Новых дефектов за границами задачи не обнаружено.

## Вопросы к приёмке

Вопросов нет.
