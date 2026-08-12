# Pilot 1 — Каталог доменных событий

**Статус:** Normative for Pilot 1

Полный перечень событий, публикуемых в Pilot 1. Событие, отсутствующее в этом списке, не публикуется. Механика доставки описана в `12-EVENT-ENGINE.md`.

## 1. Правила

1. Имя события: `<context>.<entity>.<past_tense_verb>`, только нижний регистр.
2. Событие — **факт в прошлом** и неизменяемо.
3. Запись в `outbox` выполняется в транзакции изменения данных; публикацию делает отдельный воркер.
4. Доставка at-least-once; каждый потребитель обязан быть идемпотентным по `event_id`.
5. Payload содержит идентификаторы и снимки данных, необходимые потребителю, но **не** содержит PII сверх минимально необходимого и не содержит секретов.
6. Изменение payload обратно несовместимым образом требует нового `version`.

## 2. Конверт события

```json
{
  "event_id": "01J8XG5Q3K7M2N4P6R8T0V2W4Y",
  "event_type": "commerce.order.confirmed",
  "version": 1,
  "tenant_id": "01J8XF...",
  "occurred_at": "2026-08-13T09:41:07.512Z",
  "actor_id": "01J8XE...",
  "correlation_id": "req_987xyz",
  "payload": {}
}
```

`event_id` служит ключом дедупликации у потребителя.

## 3. Каталог

### CRM

| Событие | Когда | Ключевые поля payload | Потребители |
|---|---|---|---|
| `crm.contact.created` | создан контакт | `contact_id` | Notifications, Analytics |
| `crm.contact.updated` | изменены реквизиты | `contact_id`, `changed_fields` | Analytics |
| `crm.company.created` | создана компания | `company_id` | Analytics |
| `crm.deal.created` | создана сделка | `deal_id`, `customer_type`, `customer_id`, `amount`, `currency_code` | Analytics |
| `crm.deal.stage_changed` | смена стадии | `deal_id`, `from_stage_id`, `to_stage_id` | Notifications, Analytics |
| `crm.deal.won` | сделка выиграна | `deal_id` | Commerce (подсказка создать заказ), Analytics |
| `crm.deal.lost` | сделка проиграна | `deal_id`, `reason` | Analytics |

### Commerce

| Событие | Когда | Ключевые поля payload | Потребители |
|---|---|---|---|
| `commerce.order.created` | заказ создан в `draft` | `order_id`, `customer_type`, `customer_id` | Analytics |
| `commerce.order.confirmed` | переход в `confirmed` | `order_id`, `warehouse_id`, `items[]`, `total_amount`, `currency_code` | Inventory, Notifications, Analytics |
| `commerce.order.paid` | переход в `paid` | `order_id`, `payment_id`, `amount` | Finance, Notifications |
| `commerce.order.fulfillment_started` | переход в `fulfillment` | `order_id` | Inventory |
| `commerce.order.completed` | заказ отгружен | `order_id`, `shipment_id` | Finance, Analytics, Notifications |
| `commerce.order.cancelled` | заказ отменён | `order_id`, `previous_status`, `reason` | Inventory, Finance, Notifications |
| `commerce.order.returned` | принят возврат | `order_id`, `return_id` | Inventory, Finance |

### Inventory

| Событие | Когда | Ключевые поля payload | Потребители |
|---|---|---|---|
| `inventory.stock.received` | подтверждена приёмка | `goods_receipt_id`, `warehouse_id`, `lines[]` | Analytics |
| `inventory.stock.reserved` | создан резерв | `order_id`, `warehouse_id`, `lines[]` | Commerce, Analytics |
| `inventory.stock.reservation_failed` | дефицит при подтверждении | `order_id`, `shortages[]` | Commerce, Notifications |
| `inventory.stock.released` | резерв снят | `order_id`, `reason` (`cancelled` \| `shipped`) | Analytics |
| `inventory.shipment.completed` | отгрузка подтверждена | `shipment_id`, `order_id`, `lines[]` | Commerce, Finance, Analytics |
| `inventory.return.accepted` | возврат принят на склад | `return_id`, `order_id`, `lines[]` | Commerce, Finance |

### Finance

| Событие | Когда | Ключевые поля payload | Потребители |
|---|---|---|---|
| `finance.payment.registered` | платёж создан в `pending` | `payment_id`, `order_id`, `amount`, `currency_code` | Analytics |
| `finance.payment.succeeded` | подтверждён провайдером | `payment_id`, `order_id`, `ledger_entry_id` | Commerce, Notifications |
| `finance.payment.failed` | отклонён | `payment_id`, `order_id`, `reason` | Commerce, Notifications |
| `finance.payment.refunded` | оформлен возврат средств | `payment_id`, `compensating_entry_id` | Commerce, Analytics |

### Core

| Событие | Когда | Ключевые поля payload | Потребители |
|---|---|---|---|
| `core.tenant.provisioned` | создан tenant и первый администратор | `tenant_id`, `admin_user_id` | Notifications |
| `core.user.invited` | приглашён пользователь | `user_id`, `email` | Notifications |
| `core.role.assigned` | назначена роль | `user_id`, `role_id` | Audit, Notifications |
| `core.import.completed` | завершено задание импорта | `import_job_id`, `succeeded`, `failed` | Notifications |
| `core.import.failed` | импорт прерван | `import_job_id`, `reason` | Notifications |

## 4. События, которых в Pilot 1 нет

`cart.*`, `cms.*`, `marketing.*`, `automation.*`, `procurement.*`, `pos.*`, `document.*` — соответствующие модули вне объёма (`01-SCOPE.md`, §3). Публикация такого события в коде Pilot 1 считается дефектом.

## 5. Обязательные тесты

1. Каждое событие каталога публикуется ровно один раз на соответствующем переходе.
2. Событие не публикуется, если транзакция откатилась (`EVT-01`).
3. Повторная доставка любого события не меняет состояние потребителя (`EVT-02`).
4. Событие вне каталога не публикуется — проверяется тестом-«часовым» на весь набор E2E сценариев.
5. Payload не содержит паролей, токенов и полей, помеченных как PII сверх разрешённых.
