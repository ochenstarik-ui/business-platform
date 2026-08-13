# Подсистема Доставки (Delivery)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор подсистемы
Подсистема `Delivery` управляет логистикой последней мили. Она связывает заказы из Commerce модуля с курьерами, маршрутами и внешними службами доставки. Подсистема обеспечивает трекинг статусов в реальном времени, тарификацию по зонам и аналитику эффективности логистики.

## 2. Основные сущности (Entities)

### 2.1 DeliveryOrder (Заказ на доставку)
Связующее звено между заказом клиента и логистикой.

*   **Таблица**: `delivery_orders`
*   **Поля**:
    *   `id` (UUID, PK)
    *   `order_id` (UUID, FK -> Orders, NN)
    *   `delivery_type` (Enum: `internal`, `pickup`, `external`)
    *   `status` (Enum)
    *   `destination_address` (JSONB) — Структурированный адрес (город, улица, дом, координаты)
    *   `courier_id` (UUID, FK -> Couriers)
    *   `zone_id` (UUID, FK -> DeliveryZones)
    *   `eta` (DateTime) — Ожидаемое время доставки
    *   `actual_delivery_time` (DateTime)
    *   `tracking_number` (String) — Для внешних служб

### 2.2 Courier (Курьер)
Сотрудник логистики (штатный или наемный).

*   **Таблица**: `couriers`
*   **Поля**: `id`, `user_id`, `status` (`available`, `on_delivery`, `off_duty`), `vehicle_type`, `current_location` (GeoJSON).

### 2.3 DeliveryZone (Зона доставки)
Полигон на карте с правилами тарификации.

*   **Таблица**: `delivery_zones`
*   **Поля**: `id`, `name`, `polygon` (Geometry), `base_price`, `min_order_for_free_delivery`, `estimated_time_mins`.

## 3. Жизненный цикл и Статусы (State Machine)

### Delivery Order State Machine

```mermaid
stateDiagram-v2
    [*] --> pending: Ожидает распределения
    pending --> assigned: Назначен курьер/маршрут
    assigned --> picked_up: Заказ забран со склада/ресторана
    picked_up --> in_transit: В пути к клиенту
    in_transit --> delivered: Успешно доставлен
    in_transit --> failed: Не удалось доставить (клиент не вышел и т.д.)
    failed --> pending: Возврат на переназначение (опционально)
    delivered --> [*]
```

## 4. Бизнес-процессы

### 4.1 Внутренняя логистика (Route Planning)
Система позволяет группировать несколько `DeliveryOrder` по зонам в единый маршрут (`DeliveryRoute`).
1. Диспетчер или авто-алгоритм выбирает заказы в одном секторе.
2. Маршрут оптимизируется по кратчайшему пути (TSP).
3. Маршрут назначается на `available` курьера.

### 4.2 Трекинг и подтверждение (Status Tracking)
*   **Уведомления**: При смене статуса заказа клиент получает Push/SMS.
*   **Геолокация**: Если используется Courier Mobile App, GPS координаты передаются через Job/Event Infrastructure платформы (Redis Streams/BullMQ) для отображения клиенту на карте.
*   **Подтверждение**: При переходе в статус `delivered` курьер может прикрепить фото оставленного заказа или получить цифровую подпись.

### 4.3 Интеграция с внешними службами (External Delivery)
Используется паттерн `Integration Adapter` для работы с API служб (СДЭК, DHL, Yandex.Delivery).
*   При создании `DeliveryOrder` с типом `external`, система отправляет payload в API партнера.
*   Сохраняется `tracking_number`.
*   По расписанию или через Webhook статусы внешней службы маппятся на внутренние статусы Business Platform.

## 5. Аналитика (Analytics)
Модуль предоставляет метрики для контроля качества:
*   `On-time delivery rate` (Процент доставок без опозданий, ETA vs Actual).
*   `Average delivery time` (Среднее время от `pending` до `delivered`).
*   `Courier performance` (Сводка по курьерам: количество выполненных заказов, средняя оценка).
*   `Failed delivery analysis` (Анализ причин возвратов и недовозов).
