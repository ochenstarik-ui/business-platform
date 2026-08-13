# Архитектура подсистемы Commerce Engine

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

## 1. Обзор подсистемы

Commerce Engine — это не просто изолированный интернет-магазин, а мощное транзакционное ядро платформы (platform subsystem). Сущности коммерции (Товары, Заказы, Прайс-листы) переиспользуются насквозь через все модули Business Platform (Склад/Inventory, Касса/POS, CRM, Аналитика). 
Архитектура API-first позволяет использовать Commerce Engine в headless-сценариях (мобильные приложения, сторонние витрины) и омниканальной торговле.

---

## 2. Каталог товаров (Product Catalog)

Товарный каталог построен на гибкой архитектуре, поддерживающей вариативность и расширяемость.

### Сущности
*   **`Product` (Товар)**: 
    *   Свойства: `id`, `tenant_id`, `name`, `slug`, `description` (rich text), `short_description`.
    *   `type`: `physical` (физический товар), `digital` (цифровой), `service` (услуга), `bundle` (набор).
    *   `status`: `draft`, `active`, `archived`.
    *   `featured` (boolean), `visibility` (`public`, `private`, `hidden`).
    *   Связи: `product_category_id[]` (Many-to-Many), `brand_id`.
    *   Финансы: `base_price` (структура Money: amount + currency), `compare_at_price` (перечеркнутая цена), `cost_price` (себестоимость для расчета маржинальности).
    *   Логистика: `requires_shipping`, `weight`, `dimensions` (L, W, H).
    *   Склад: `track_inventory` (boolean), `min_order_qty`, `max_order_qty`.
    *   `meta`: SEO поля, `tax_class_id`.
*   **`ProductVariant` (Вариация / SKU)**:
    *   Конкретное воплощение товара (например, "Красная футболка, размер L").
    *   Свойства: `id`, `product_id`, `sku`, `barcode` (EAN/UPC).
    *   `attribute_values`: JSONB (например, `{"color": "Red", "size": "L"}`).
    *   Переопределения: `price`, `cost_price`, `weight`, `dimensions`, `images[]`.
    *   `is_default` (вариация по умолчанию при открытии страницы).
*   **Справочники**: 
    *   `Attribute` & `AttributeValue` (Цвет, Размер, Материал).
    *   `Category` (иерархическое дерево, specific for tenant).
    *   `Brand` (`id`, `name`, `logo`, `description`).
*   **`PriceList` (Прайс-листы)**:
    *   Многоуровневая система цен. Специфичны для Tenant.
    *   Привязка к группе клиентов (`customer_group`) или периоду (`date_range`).
    *   Позволяет задать Price override (переопределение цены) для конкретного `ProductVariant`.

---

## 3. Механизм ценообразования (Pricing Engine)

Алгоритм резолюции цены (Price Resolution Algorithm) отрабатывает в реальном времени при добавлении в корзину и отрисовке витрины. Приоритет вычисления (от высшего к низшему):

1.  **Date-range promotional pricing**: Временная скидка/акция на товар (Flash sale).
2.  **Volume/tier pricing**: Оптовая цена за объем (например, при покупке от 10 шт.).
3.  **Customer group pricing / PriceList**: Цена из прайс-листа, привязанного к авторизованному B2B клиенту.
4.  **Variant override**: Специфичная цена конкретной вариации.
5.  **Base price**: Базовая цена продукта.

---

## 4. Скидки и промоакции (Discounts & Promotions)

Модуль управления маркетинговыми активностями (Rule-based engine).

*   **`Discount`**: Описание скидки. Может быть процентной (percentage) или фиксированной суммой (fixed amount). Применяется к: `product`, `category`, `cart_total`, `shipping`.
*   **`Promotion`**: Маркетинговая кампания, объединяющая несколько правил и условий (conditions).
*   **`Coupon`**: Текстовый код (например, "SUMMER20"). Может быть `single-use` или `multi-use` с глобальным/персональным лимитом использования.
*   **Условия (Conditions)**: Минимальная сумма корзины (`minimum_cart_total`), наличие специфичных товаров, сегмент клиентов, временные рамки (start/end date).
*   **Правила наложения (Stacking rules)**: Настройки конкуренции промоакций — могут ли скидки суммироваться (combine) или применяется только максимальная.

---

## 5. Корзина (Cart)

*   **Сущность `Cart`**: `id`, `tenant_id`, `customer_id` (nullable для гостей), `session_id`.
*   **Сущность `CartItem`**: `product_variant_id`, `quantity`, `unit_price`, `discount`, `total`.
*   **Жизненный цикл (Cart expiry)**: Хранится 30 дней для авторизованных, 7 дней для guest-пользователей.
*   **Слияние (Cart merge)**: При авторизации гостя его текущая сессионная корзина мержится с сохраненной в БД.
*   **Функции**: Сохраненные корзины (Shareable carts), Списки желаний (Wishlists).
*   **События (Events)**: `cart.item_added`, `cart.abandoned` (генерируется background-воркером после 1 часа неактивности для запуска триггерной email-рассылки).

---

## 6. Управление заказами (Order)

Заказ — центральный документ, связывающий клиента, товары, платежи и доставку.

*   **Сущность `Order`**: `id`, `tenant_id`, `order_number` (человекочитаемый, например #ORD-2023-1045), `customer_id`, `status`, `source`.
*   **Сущность `OrderLine`**: Snapshot (слепок) товара на момент покупки. Хранит: `product_variant_id`, `name`, `sku`, `quantity`, `unit_price`, `discount`, `tax`, `total`. (Защита от изменения цены/названия товара в будущем).
*   **Метаданные заказа**: `billing_address`, `shipping_address`, `shipping_method`, `shipping_cost`, `payment_method`, `notes`, `tags`.
*   **Источник (Source)**: Откуда поступил заказ: `online_shop`, `pos` (офлайн касса), `manual` (создан менеджером), `api` (мобильное приложение), `crm`.

### Диаграмма: Конечный автомат статусов заказа (Order State Machine)

> **[FUTURE]** Ниже — целевая машина состояний полноценного e-commerce заказа. В Pilot 1 реализуется сокращённый набор (`draft → confirmed → paid → fulfillment → completed`, плюс `cancelled` и `returned`); нормативная версия — `pilot1/PILOT-1-STATE-MACHINES.md`. Состояния `pending`, `on_hold`, `partially_shipped`, `delivered` и `refunded` в пилот не входят.

```mermaid
stateDiagram-v2
    [*] --> draft: Create (e.g. from quote)
    [*] --> pending: Checkout completed
    
    pending --> confirmed: Payment authorized / Manual approve
    pending --> cancelled: Cancelled by user/timeout
    
    confirmed --> paid: Payment captured
    confirmed --> on_hold: Fraud check / Issue
    on_hold --> confirmed: Issue resolved
    
    paid --> processing: Sent to fulfillment
    processing --> partially_shipped: Part of items sent
    processing --> shipped: All items sent
    partially_shipped --> shipped: Remaining items sent
    
    shipped --> delivered: Carrier confirmation
    delivered --> completed: 14 days passed (no return)
    
    paid --> refunded: Full Refund
    shipped --> refunded: Return & Refund
    
    cancelled --> [*]
    completed --> [*]
    refunded --> [*]
```

---

## 7. Платежи (Payment)

*   **Сущность `Payment`**: `order_id`, `amount` (Money), `method`, `status`, `gateway_reference` (ID транзакции в Stripe/PayPal).
*   **Статусы платежа**: `pending` → `processing` → `paid` → `failed` → `refunded`.
*   **Сплит-оплата (Split payment)**: Поддержка нескольких платежей на один заказ (например, 50% предоплата картой, 50% наличными при получении).
*   **Методы (Payment methods)**: `card`, `cash` (наложенный платеж), `bank_transfer` (выставление счета), `installments` (рассрочка), `gift_card`, `store_credit` (внутренний баланс).

---

## 8. Возвраты и компенсации (Refunds & Returns)

*   **Сущность `Return`**: `order_id`, `lines[]` (какие конкретно позиции возвращаются), `reason`, `status`. Поддержка частичных возвратов (Partial returns).
*   **Сущность `Refund`**: `payment_id`, `amount`, `reason`, `method` (возврат на оригинальное средство платежа или зачисление на `store_credit`).
*   **Склад**: Автоматическое или ручное восстановление остатков (Stock restoration) при подтверждении возврата на склад.

---

## 9. Налогообложение (Tax Engine)

*   **Сущность `TaxClass`**: Налоговый класс товара (`Standard`, `Reduced`, `Zero`, `Exempt`).
*   **Сущность `TaxRate`**: Ставка, зависящая от `tax_class_id`, страны (`country`) и региона/штата (`region`).
*   **Вычисление (Tax calculation)**: Налог рассчитывается постночно (per line) и на стоимость доставки.
*   **Отображение**: Поддержка стран с ценами, включающими налог (Tax-inclusive, Европа/РФ) и без налога (Tax-exclusive, США).
*   **B2B Налоги**: Валидация VAT-номеров, механизм reverse charge (перенос ответственности по уплате НДС).

---

## 10. Клиент (Customer)

Интеграция с подсистемой CRM. В контексте Commerce `Customer` — роль стороны заказа и ссылается на `CRM Contact` или `CRM Company`; отдельная дублирующая таблица Customer не создаётся.
*   **Профиль**: Сохраненные `billing/shipping` адреса, привязанные методы оплаты (токенизированные карты), история заказов.
*   **Guest checkout**: Оформление без создания аккаунта с генерацией теневого профиля для аналитики.
*   **Группы (Customer groups)**: Сегментация — `retail` (розница), `wholesale` (опт), `vip`, `employee`. Группы влияют на PriceLists и доступность Promotions.

---

## 11. Доставка (Delivery/Shipping)

*   **`ShippingMethod`**: `id`, `name`, `carrier` (FedEx, UPS, ПР), `pricing_type` (`flat` - фиксированная, `weight-based` - по весу, `price-based` - от суммы, `free` - бесплатно).
*   **`ShippingZone`**: Географические зоны (страны, регионы, почтовые индексы), к которым применимы методы.
*   **API Интеграция**: Динамический расчет стоимости через API курьерских служб в реальном времени.

---

## 12. Расширенные возможности

*   **Цифровые товары (Digital products)**: Автогенерация защищенных ссылок на скачивание (лимиты по времени и количеству скачиваний). Генерация и выдача лицензионных ключей (License keys).
*   **Бандлы (Bundles)**:
    *   *Fixed bundle*: Жесткий набор (например, "PS5 + 2 игры").
    *   *Configurable bundle*: Конструктор ("Собери свой ПК", выбор комплектующих из групп).
    *   Синхронизация инвентаря бандла с инвентарем его составных частей.
*   **B2B Коммерция**: Минимальный объем заказа (MOQ), персональные PriceLists для компаний-контрагентов, поле Purchase Order (PO) number, корпоративный Approval workflow (согласование заказов внутри компании клиента), оплата с отсрочкой (NET 30/60 terms).

---

## 13. Система событий (Event-Driven Architecture)

Платформа публикует события в глобальный Event Bus для асинхронной обработки:
*   `product.created`, `product.updated`, `product.published`
*   `cart.abandoned`
*   `order.created`, `order.paid`, `order.shipped`, `order.cancelled`
*   `refund.created`

---

## 14. ER Диаграмма (Commerce Entity-Relationship)

```mermaid
erDiagram
    TENANT ||--o{ PRODUCT : has
    PRODUCT ||--o{ PRODUCT_VARIANT : contains
    PRODUCT }|--|{ CATEGORY : belongs_to
    PRODUCT }o--o| BRAND : manufactured_by
    PRODUCT_VARIANT ||--o{ ORDER_LINE : "sold as"
    
    CUSTOMER ||--o{ ORDER : places
    CUSTOMER ||--o{ CART : owns
    CUSTOMER }o--o| CUSTOMER_GROUP : belongs_to
    
    CART ||--o{ CART_ITEM : contains
    CART_ITEM }o--|| PRODUCT_VARIANT : references
    
    ORDER ||--|{ ORDER_LINE : includes
    ORDER ||--o{ PAYMENT : has
    ORDER ||--o{ RETURN : subject_to
    
    PAYMENT ||--o| REFUND : can_have
    
    PRICE_LIST ||--o{ PRICE_OVERRIDE : defines
    PRICE_LIST }o--o| CUSTOMER_GROUP : targets
```
