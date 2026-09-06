# AUDIT-FIX — выровнять деньги в OpenAPI (MoneyTransport)

Операционная задача (не из плана — запись на доску не добавляй). По консенсусу
всех аудитов: `api/openapi.yaml` объявляет деньги как `integer/int64`
(`MoneyAmount`), а API реально отдаёт объект `{ amount_minor: string,
currency_code: string }`. Клиент по спецификации теряет точность за 2^53.
Приведи контракт к реальности.

## Что сделать (только `api/openapi.yaml`)
1. Определи схему `MoneyTransport`:
   ```yaml
   MoneyTransport:
     type: object
     required: [amount_minor, currency_code]
     properties:
       amount_minor: { type: string, pattern: '^-?[0-9]+$', description: 'Целые минорные единицы строкой (точность за 2^53)' }
       currency_code: { type: string, minLength: 3, maxLength: 3 }
   ```
2. Заменить **все** ссылки на `MoneyAmount` на `MoneyTransport`: `Deal.amount`,
   `DealWriteRequest.amount`, `ProductVariant.price`, `ProductWriteRequest.variants[].price`,
   `Order.total_amount`, `OrderItem.unit_price`, `OrderItem.line_total`,
   `Payment.amount`, `PaymentWriteRequest.amount`, `CashFlowReport.inflow/outflow/net`,
   `CashFlowReport.lines[].inflow/outflow`. Найди все вхождения `MoneyAmount` и не пропусти.
3. Старую `MoneyAmount` удалить (или оставить только если на неё что-то опирается —
   тогда объясни в отчёте).

## Проверка
`npm run lint:api` (redocly) должен быть зелёным. Формой ответа сверься с
`apps/api/src/orders.ts` (реальный ответ) — контракт должен ей соответствовать.

## Сдать (по CRON-AUTONOMY)
Ветка `grok/audit-fix-money-openapi`, отчёт в `agents/grok/done`. Код кроме
`api/openapi.yaml` не менять. PR не открывать — заберёт ревьюер.
