# KRONA-DEV-52 — Заказы: API поверх расчёта цены (W-52)

**Состояние:** `in_review`

**Ветка:** `codex/krona-dev-52-orders-api`  
**Сравнение:** <https://git.ochenstarik.ru/ochenstarik/business-platform/compare/main...codex/krona-dev-52-orders-api>

## Что сделано

- Новая обратимая миграция расширяет уже существующую таблицу `orders`,
  создаёт `order_lines` и append-only `order_state_transitions`. Для строк и
  переходов включены `RLS` и `FORCE RLS`; связь строки с заказом проверяется
  составным FK по `tenant_id`, `order_id` и `currency_code`.
- `OrdersService` создаёт, читает и постранично перечисляет заказы. Итог и
  разложение каждой строки вычисляются только `priceOrder` из `@krona/core`,
  после чего подытог, скидка, основание, налог и итог сохраняются как `BIGINT`.
- Создание и каждый переход состояния дописывают `audit_log` в той же
  транзакции. Переход защищён `version`, а отдельный журнал переходов хранит
  автора, событие, исходное и новое состояние.
- Подключены `GET/POST /orders`, `GET /orders/{id}`,
  `POST /orders/{id}/confirm` и `POST /orders/{id}/cancel`; списки используют
  подписанные курсоры из `@krona/core`.

## Машина состояний

Объявлены состояния `draft`, `confirmed`, `paid`, `fulfillment`, `completed`,
`cancelled`, `returned`. Данные переходов соответствуют Pilot 1:

- `draft → confirmed`;
- `draft|confirmed|paid|fulfillment → cancelled`;
- `confirmed → paid → fulfillment → completed → returned`.

Недопустимый переход отвергает `fireTransition` из `@krona/core` с
`ConflictError`; транзакция откатывается, поэтому `orders`, журнал переходов и
audit не меняются. Текущий общий HTTP mapping возвращает для этого `409`.

## Проверки

- `npm run lint && npm run typecheck && npm test && npm run build` — успешно,
  659 тестов прошли, один условный integration-тест пропущен без URL БД.
- `npm run check` — успешно: документы, доска, OpenAPI, границы модулей,
  typecheck, build и полный набор тестов зелёные.
- На отдельной чистой PostgreSQL 17 применены все миграции, выполнен живой
  integration-тест заказов и проверена обратная миграция. Подтверждены RLS,
  cross-tenant отказ составного FK, неизменность снимка цены, ровно одна запись
  перехода и две audit-записи для create + confirm.

## Осознанные границы

- В `main` таблица `orders` уже создана W-48 для панели, поэтому миграция W-52
  расширяет её без удаления данных, а не создаёт повторно.
- Таблицы `product_variants` ещё нет: она входит в будущие B-01/B-02. Поэтому
  команда W-52 принимает уже разрешённые цену, налог, название и SKU, а FK к
  варианту не выдуман. При B-01/B-02 источник снимка нужно подключить к каталогу
  и добавить составной FK `(tenant_id, product_variant_id)`.
- Денежные поля ответа намеренно расходятся с текущим `MoneyAmount` в
  `api/openapi.yaml`: API использует `toTransport`, то есть строку минорных
  единиц вместе с `currency_code`, чтобы не терять значения выше безопасного
  целого JSON.

CLI не авторизован на Forgejo, поэтому вместо формально открытого PR опубликована
ветка и сохранена compare-ссылка. По `agents/CRON-AUTONOMY.md` этого достаточно
для приёмки: ревьюер забирает опубликованную ветку самостоятельно.
