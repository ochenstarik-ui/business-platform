# KRONA-DEV-11 — API истории изменений контакта/компании (W-11)

**Состояние:** `in_review`

**Ветка:** `codex/krona-dev-11-history-api`
**Сравнение:** <https://git.ochenstarik.ru/ochenstarik/business-platform/compare/main...codex/krona-dev-11-history-api>

## Что сделано

- Один `HistoryService` обслуживает оба типа цели: `contact` и `company`.
  Маршруты: `GET /contacts/:id/history` и
  `GET /companies/:id/history`; оба требуют `contacts:read`.
- Выборка идёт из фактических колонок журнала
  `(tenant_id, target_type, target_id)`, в порядке
  `(occurred_at DESC, id DESC)`. Tenant берётся только из request context.
- Постраничность построена по raw audit events: `limit + 1`, keyset anchor и
  HMAC-подписанный ULID-курсор. Добавлен отдельный
  `HISTORY_CURSOR_SECRET` в `.env.example`, `docker-compose.yml` и startup.
- Audit rows преобразуются в `DomainEvent`, после чего сведение полей полностью
  делегировано принятому `buildFieldHistory` из `@krona/core`. Собственной
  логики схлопывания нет.
- Миграция `202609060009_history_payload` добавляет append-only журналу
  объектный JSONB `payload`. Создание, изменение и удаление контактов и компаний
  теперь сохраняют `payload.changes` в одной транзакции с изменением.
- Перед update/delete строка блокируется `FOR UPDATE`; поэтому `from` и `to`
  относятся к одному последовательному состоянию записи.

## Форма ответа и скрытие

Элемент ответа совпадает с `FieldHistoryEntry`: `field`, `actorId`,
`occurredAt`, `eventId`, `from`, `to`, `collapsedCount`.

- «Поля не было»: `{ "kind": "absent" }`.
- Явно очищенное поле: `{ "kind": "value", "value": null }` (или пустая
  строка). Эти состояния не смешиваются.
- Скрытое значение: `{ "kind": "redacted" }`, без свойства `value`.

Fail-closed скрываются `email`, `phone`, `tax_number` и `custom_fields`.
Тест дополнительно проверяет, что email отсутствует в сериализованном ответе.

## Проверки

- `npm install` — зависимости актуальны, lock-файлы не изменились. npm сообщил
  о 28 уже известных audit findings (14 moderate, 9 high, 5 critical); эта
  задача зависимости не обновляет.
- `npm run lint && npm run typecheck && npm test && npm run build` — успешно:
  740 тестов прошли, один условный `orders-isolation` пропущен без URL БД;
  сборка всех 15 workspace-пакетов успешна.
- `npm run tasks validate` — успешно: 117 задач плана, 54 записи доски.
- `npm run lint:api` — OpenAPI валиден.
- На отдельном PostgreSQL 17 применены миграции `001–009`. Живой
  `isolation-test` проверил полный путь update контакта → audit payload →
  `buildFieldHistory`, redaction email, ноль строк без tenant context и
  невидимость чужой истории даже при прямом SQL без прикладного tenant-фильтра.
- `npm run check` останавливается до кодовых стадий на уже присутствующей в
  свежем `origin/main` рассинхронизации генерируемых метаданных
  `VALIDATION-REPORT.md`. Файлов документации задача не меняет; вручную
  генерируемый отчёт не правил из-за границ задания.

## Ограничение исходных данных

До миграции `202609060009` в `audit_log` не было payload с изменениями полей:
хранились только actor/action/target/request/time. Старые строки получают
пустой объект и остаются читаемыми, но восстановить прежние значения из них
невозможно без отдельного источника или backfill. Полная полевая история
начинается с новых CRM-мутаций после применения миграции.
