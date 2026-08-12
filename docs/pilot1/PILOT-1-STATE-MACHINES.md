# Pilot 1 — Машины состояний

**Статус:** Normative for Pilot 1
**Закрывает:** discovery-результат №3 из `99-PILOT-1-DELIVERY-PLAN.md`, требование REQ-ORD-003

Документ определяет допустимые состояния и переходы для Order, Payment, Reservation, Shipment и Return в объёме Pilot 1. Любой переход, не перечисленный здесь, отклоняется с `422 INVALID_STATE_TRANSITION`.

Расширенная машина состояний из `21-COMMERCE.md` описывает целевой e-commerce и в пилот не входит.

## 1. Общие правила

1. Состояние хранится в колонке `status` владельца агрегата; переходы фиксируются в append-only таблице `*_state_transitions` (`from`, `to`, `actor_id`, `reason`, `occurred_at`).
2. Переход выполняется в транзакции вместе со своими побочными эффектами: проводками регистров и записью в outbox.
3. Конкурентный переход защищён оптимистичной блокировкой (`version`) — второй запрос получает `409 CONFLICT`.
4. Повторная команда с тем же `Idempotency-Key` возвращает результат первой и не создаёт нового перехода.
5. Терминальные состояния необратимы: выход из них возможен только созданием нового документа.

## 2. Order

### Состояния

| Состояние | Смысл | Влияние на остатки и деньги |
|---|---|---|
| `draft` | заказ формируется, позиции изменяемы | нет |
| `confirmed` | состав зафиксирован, товар зарезервирован | запись в Reservation Ledger |
| `paid` | оплата зарегистрирована | запись в Finance Ledger |
| `fulfillment` | идёт сборка и отгрузка | резерв удерживается |
| `completed` | заказ отгружен полностью | Stock Ledger: расход; резерв снят |
| `cancelled` | заказ отменён до отгрузки | резерв снят, оплата возвращена компенсацией |
| `returned` | после отгрузки оформлен полный возврат | компенсирующие проводки склада и финансов |

### Диаграмма

```mermaid
stateDiagram-v2
    [*] --> draft: create order
    draft --> confirmed: confirm (reserve stock)
    draft --> cancelled: cancel

    confirmed --> paid: payment succeeded
    confirmed --> cancelled: cancel (release reservation)

    paid --> fulfillment: start fulfillment
    paid --> cancelled: cancel (release reservation + compensating finance entry)

    fulfillment --> completed: shipment completed
    fulfillment --> cancelled: cancel before shipment

    completed --> returned: return accepted

    cancelled --> [*]
    returned --> [*]
```

### Правила переходов

| Переход | Предусловие | Побочный эффект | Отказ |
|---|---|---|---|
| `draft → confirmed` | все позиции доступны на выбранном складе | `reservation` в Reservation Ledger; snapshot цен и названий в OrderItem | `422 INSUFFICIENT_STOCK` со списком дефицита |
| `draft → cancelled` | — | — | — |
| `confirmed → paid` | сумма платежа равна сумме заказа | неизменяемая запись Finance Ledger | `422 PAYMENT_AMOUNT_MISMATCH` |
| `confirmed → cancelled` | — | `reservation_release` | — |
| `paid → fulfillment` | заказ оплачен | — | — |
| `paid → cancelled` | отгрузка не начата | `reservation_release` + компенсирующая финансовая проводка | `422 ORDER_ALREADY_SHIPPED` |
| `fulfillment → completed` | отгружены все позиции | `reservation_release` + расход в Stock Ledger | `422 SHIPMENT_INCOMPLETE` |
| `fulfillment → cancelled` | отгрузка не подтверждена | `reservation_release` | `422 ORDER_ALREADY_SHIPPED` |
| `completed → returned` | возврат принят на склад | приход в Stock Ledger + компенсирующая финансовая проводка | — |

Частичная отгрузка и частичный возврат в Pilot 1 не поддерживаются: заказ отгружается целиком. Это осознанное упрощение, снимаемое отдельным `REQ-*`.

## 3. Payment

```mermaid
stateDiagram-v2
    [*] --> pending: payment registered
    pending --> succeeded: provider confirmed
    pending --> failed: provider declined
    failed --> [*]
    succeeded --> refunded: refund issued
    succeeded --> [*]
    refunded --> [*]
```

- Финансовая запись создаётся **только** при переходе `pending → succeeded`.
- `refunded` не редактирует исходную запись, а добавляет компенсирующую (инвариант FIN-01).
- Повторный webhook провайдера с тем же `provider_reference` не создаёт второй платёж (инвариант IDEM-01).

## 4. Reservation

```mermaid
stateDiagram-v2
    [*] --> active: order confirmed
    active --> released: order cancelled
    active --> consumed: shipment completed
    released --> [*]
    consumed --> [*]
```

- `active` — сумма проводок резерва по заказу больше нуля.
- `consumed` и `released` различаются причиной снятия, но оба записывают `reservation_release`.
- Резерв никогда не изменяет `quantity_on_hand` (инвариант INV-02).

## 5. Shipment

```mermaid
stateDiagram-v2
    [*] --> draft: shipment created
    draft --> shipped: confirm shipment
    draft --> cancelled: cancel before confirmation
    shipped --> [*]
    cancelled --> [*]
```

- `draft → shipped` в одной транзакции: `reservation_release`, расход в Stock Ledger, перевод Order в `completed`.
- Отгрузка подтверждается один раз; повтор возвращает результат первой операции по `Idempotency-Key`.

## 6. Return

```mermaid
stateDiagram-v2
    [*] --> requested: return requested
    requested --> accepted: goods received at warehouse
    requested --> rejected: return declined
    accepted --> [*]
    rejected --> [*]
```

- `accepted` порождает приход в Stock Ledger и компенсирующую финансовую проводку, после чего Order переходит в `returned`.
- Возврат возможен только для заказа в состоянии `completed`.

## 7. Матрица прав на переходы

| Переход | Owner/Admin | Sales Manager | Warehouse Manager | Finance Manager | Auditor |
|---|:--:|:--:|:--:|:--:|:--:|
| `draft → confirmed` | ✔ | ✔ | — | — | — |
| `* → cancelled` | ✔ | ✔ | — | — | — |
| `confirmed → paid` | ✔ | — | — | ✔ | — |
| `paid → fulfillment` | ✔ | — | ✔ | — | — |
| `fulfillment → completed` | ✔ | — | ✔ | — | — |
| `completed → returned` | ✔ | — | ✔ | — | — |

Полная матрица прав — `PILOT-1-RBAC-MATRIX.md`.

## 8. Обязательные тесты

1. Каждый допустимый переход выполняется и фиксируется в таблице переходов.
2. Каждый недопустимый переход возвращает `422` и не меняет состояние.
3. Подтверждение при дефиците не создаёт резерв и возвращает список недостающих позиций.
4. Два параллельных подтверждения одного заказа: ровно одно успешно.
5. Повторная команда с тем же `Idempotency-Key` не создаёт второго перехода и второй проводки.
6. Отмена после отгрузки отклоняется.
