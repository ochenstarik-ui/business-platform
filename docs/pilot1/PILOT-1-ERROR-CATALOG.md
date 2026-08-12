# Pilot 1 — Каталог ошибок API

**Статус:** Normative for Pilot 1

Формат ответа об ошибке определён в `14-API-ARCHITECTURE.md`. Здесь зафиксированы коды, которые клиент вправе обрабатывать программно. Код — часть публичного контракта: его нельзя переименовать без новой версии API.

## 1. Формат

```json
{
  "errors": [{
    "code": "INSUFFICIENT_STOCK",
    "message": "Недостаточно товара для подтверждения заказа",
    "field": null,
    "details": {
      "shortages": [
        { "product_variant_id": "01J8XG...", "sku": "TSH-RED-M", "requested": 10, "available": 3 }
      ]
    }
  }],
  "meta": { "request_id": "req_432rst" }
}
```

`message` предназначен для человека и может меняться. Логика клиента строится на `code` и `details`.

## 2. Общие коды

| Код | HTTP | Когда |
|---|---|---|
| `VALIDATION_ERROR` | 400 | нарушение формата или правил валидации поля |
| `UNAUTHENTICATED` | 401 | токен отсутствует, истёк или недействителен |
| `FORBIDDEN` | 403 | роль или scope токена не разрешает операцию |
| `NOT_FOUND` | 404 | ресурс отсутствует **или** принадлежит другому tenant |
| `CONFLICT` | 409 | нарушение уникальности или устаревшая `version` |
| `IDEMPOTENCY_KEY_REUSED` | 409 | тот же ключ использован с другим телом запроса |
| `UNPROCESSABLE` | 422 | бизнес-правило не позволяет выполнить операцию |
| `RATE_LIMITED` | 429 | превышен лимит запросов |
| `INTERNAL_ERROR` | 500 | непредвиденная ошибка |
| `SERVICE_UNAVAILABLE` | 503 | обслуживание или недоступная зависимость |

Ресурс чужого tenant всегда возвращает `404`, а не `403`: `403` подтвердил бы существование записи и стал бы каналом утечки.

## 3. Заказы и склад

| Код | HTTP | Когда | `details` |
|---|---|---|---|
| `INVALID_STATE_TRANSITION` | 422 | переход не разрешён машиной состояний | `from`, `to`, `allowed[]` |
| `INSUFFICIENT_STOCK` | 422 | доступного остатка не хватает при подтверждении | `shortages[]` |
| `ORDER_EMPTY` | 422 | подтверждение заказа без позиций | — |
| `ORDER_ALREADY_SHIPPED` | 422 | отмена после отгрузки | `shipment_id` |
| `SHIPMENT_INCOMPLETE` | 422 | завершение заказа при неотгруженных позициях | `missing_lines[]` |
| `RESERVATION_NOT_FOUND` | 422 | снятие несуществующего резерва | `order_id` |
| `RETURN_NOT_ALLOWED` | 422 | возврат для заказа не в состоянии `completed` | `order_status` |
| `WAREHOUSE_MISMATCH` | 422 | отгрузка со склада, отличного от склада резерва | `expected`, `actual` |

## 4. Финансы

| Код | HTTP | Когда | `details` |
|---|---|---|---|
| `PAYMENT_AMOUNT_MISMATCH` | 422 | сумма платежа не равна сумме заказа | `expected`, `provided` |
| `CURRENCY_MISMATCH` | 422 | валюта платежа отличается от валюты заказа | `order_currency`, `payment_currency` |
| `PAYMENT_ALREADY_SETTLED` | 409 | повторная регистрация того же `provider_reference` | `payment_id` |
| `LEDGER_IMMUTABLE` | 422 | попытка изменить финансовую проводку | `entry_id` |
| `ACCOUNT_CURRENCY_MISMATCH` | 422 | счёт учёта в другой валюте | `account_currency` |

## 5. CRM и справочники

| Код | HTTP | Когда | `details` |
|---|---|---|---|
| `DUPLICATE_CONTACT` | 409 | контакт с таким email/телефоном уже есть в tenant | `existing_id`, `matched_field` |
| `DUPLICATE_SKU` | 409 | `sku` занят в пределах tenant | `existing_id` |
| `CUSTOMER_REFERENCE_INVALID` | 422 | `customer_type`/`customer_id` не соответствуют существующей записи | `customer_type`, `customer_id` |
| `DEAL_STAGE_INVALID` | 422 | стадия не принадлежит воронке сделки | `pipeline_id`, `stage_id` |

## 6. Импорт

| Код | HTTP | Когда | `details` |
|---|---|---|---|
| `IMPORT_FILE_INVALID` | 400 | файл не читается или не CSV | `reason` |
| `IMPORT_COLUMN_MISSING` | 400 | нет обязательной колонки | `missing[]` |
| `IMPORT_TOO_LARGE` | 413 | превышен лимит строк или размера | `limit` |
| `IMPORT_PARTIAL_FAILURE` | 200 | задание завершено, часть строк отклонена | `succeeded`, `failed`, `report_url` |

`IMPORT_PARTIAL_FAILURE` возвращается со статусом `200`, поскольку задание выполнено успешно; сведения о непринятых строках — часть результата, а не ошибка выполнения.

## 7. Правила добавления кода

1. Код — `SCREAMING_SNAKE_CASE`, без указания модуля в имени.
2. Новый код добавляется одновременно в этот файл и в `api/openapi.yaml`.
3. Для каждого кода существует тест, вызывающий именно его.
4. `details` не содержит внутренних идентификаторов инфраструктуры, SQL-фрагментов и стек-трейсов.
