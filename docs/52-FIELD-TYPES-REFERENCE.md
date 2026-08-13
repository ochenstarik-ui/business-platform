# 52 — Field Types Reference

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

Настоящий документ содержит полное описание всех поддерживаемых типов полей (Field Types) в Configuration Engine платформы Business Platform. 

Платформа предоставляет богатый набор типизированных полей (39 типов) для построения бизнес-объектов любой сложности. Типы полей определяют не только способ хранения, но и валидацию, форматирование в API, агрегацию, а также UI-компоненты для их отображения.

---

## Base Text Types (Текстовые поля)

### 1. `text` (Текст)
* **Description**: Однострочное текстовое поле. Используется для имен, коротких названий, артикулов.
* **Storage**: `varchar(500)` или строковое значение в JSONB.
* **Validation**: `min_length`, `max_length`, `pattern` (RegEx).
* **Filter operators**: `eq`, `not_eq`, `contains`, `not_contains`, `starts_with`, `ends_with`, `is_empty`, `is_not_empty`.
* **Sortable**: Да.
* **Full-text searchable**: Да.
* **Analytics**: `COUNT`, `COUNT_DISTINCT`.
* **API representation**: `string`.
* **Special notes**: При превышении 500 символов UI автоматически предложит использовать `long_text`.

### 2. `long_text` (Длинный текст)
* **Description**: Многострочное текстовое поле. Подходит для описаний, комментариев, заметок.
* **Storage**: `text`.
* **Validation**: `min_length`, `max_length`.
* **Filter operators**: `contains`, `not_contains`, `is_empty`, `is_not_empty`.
* **Sortable**: Нет.
* **Full-text searchable**: Да.
* **Analytics**: `COUNT`, `COUNT_DISTINCT`.
* **API representation**: `string`.
* **Special notes**: В UI отображается как `textarea`.

### 3. `rich_text` (Форматированный текст)
* **Description**: Текст с поддержкой форматирования (Rich Text). Используется для статей, сложных описаний, шаблонов писем.
* **Storage**: Tiptap JSON (хранится в `JSONB`).
* **Validation**: ограничение по размеру контента.
* **Filter operators**: `contains`, `is_empty`, `is_not_empty` (поиск ведется по извлеченному plain text).
* **Sortable**: Нет.
* **Full-text searchable**: Да (индексируется извлеченный текст без тегов).
* **Analytics**: `COUNT`.
* **API representation**: `object` (Tiptap JSON AST) + опционально отрендеренный `html`.
* **Special notes**: Для полнотекстового поиска генерируется скрытая колонка или поле с чистым текстом.

---

## Number Types (Числовые поля)

### 4. `integer` (Целое число)
* **Description**: Целочисленное значение. Возраст, количество, штуки.
* **Storage**: `integer` / `bigint`.
* **Validation**: `min`, `max`.
* **Filter operators**: `eq`, `not_eq`, `gt`, `lt`, `gte`, `lte`, `between`, `is_empty`.
* **Sortable**: Да.
* **Full-text searchable**: Нет.
* **Analytics**: `SUM`, `AVG`, `MIN`, `MAX`, `COUNT`.
* **API representation**: `number`.

### 5. `decimal` (Дробное число)
* **Description**: Число с плавающей точкой или фиксированной точностью. Вес, габариты, коэффициенты.
* **Storage**: `numeric(20,6)`.
* **Validation**: `min`, `max`, `precision`, `scale`.
* **Filter operators**: `eq`, `not_eq`, `gt`, `lt`, `gte`, `lte`, `between`, `is_empty`.
* **Sortable**: Да.
* **Full-text searchable**: Нет.
* **Analytics**: `SUM`, `AVG`, `MIN`, `MAX`, `COUNT`.
* **API representation**: `number`.

### 6. `money` (Деньги)
* **Description**: Денежная сумма с указанием валюты.
* **Storage**: Композитный тип в JSONB: `{ amount_minor: integer, currency_code: string }`, где `amount_minor` — целое число в минимальных единицах валюты (копейки, центы), а `currency_code` — код ISO 4217. Для системных полей ядра вместо JSONB используются отдельные колонки `*_amount BIGINT` + `currency_code CHAR(3)` (`07-DATABASE-ARCHITECTURE.md`, §2.5).
* **Validation**: `min_amount`, `max_amount`, `allowed_currencies`.
* **Filter operators**: `eq`, `gt`, `lt`, `gte`, `lte`, `between`, `is_empty` (операции применяются к `amount`, если совпадает `currency`).
* **Sortable**: Да (при группировке по валюте или приведении к базовой валюте).
* **Full-text searchable**: Нет.
* **Analytics**: `SUM`, `AVG`, `MIN`, `MAX` (с группировкой по `currency`).
* **API representation**: `object` `{ amount: 1000, currency: "USD", formatted: "$10.00" }`.
* **Special notes**: В UI отображается с форматированием, зависящим от локали пользователя.

### 7. `percentage` (Процент)
* **Description**: Процентное значение. Налоги, скидки, доли.
* **Storage**: `numeric(10,4)` (значение 0.15 означает 15%).
* **Validation**: `min`, `max`.
* **Filter operators**: `eq`, `gt`, `lt`, `gte`, `lte`, `between`.
* **Sortable**: Да.
* **Full-text searchable**: Нет.
* **Analytics**: `AVG`, `MIN`, `MAX`.
* **API representation**: `number`.
* **Special notes**: UI автоматически умножает значение на 100 и добавляет знак `%`.

---

## Boolean (Логические поля)

### 8. `boolean` (Да / Нет)
* **Description**: Логический флаг.
* **Storage**: `boolean`.
* **Validation**: `required`.
* **Filter operators**: `eq` (`true`, `false`, `null`), `is_empty`.
* **Sortable**: Да (false < true).
* **Full-text searchable**: Нет.
* **Analytics**: `COUNT` по значению `true`, расчет доли от общего количества.
* **API representation**: `boolean`.

---

## Date & Time Types (Дата и время)

### 9. `date` (Дата)
* **Description**: Дата без времени. Дни рождения, даты контрактов.
* **Storage**: `date`.
* **Validation**: `min_date`, `max_date`, `disable_past`, `disable_future`.
* **Filter operators**: `eq`, `not_eq`, `gt`, `lt`, `gte`, `lte`, `between`, `is_empty`, `is_relative` (например, "в ближайшие 7 дней").
* **Sortable**: Да.
* **Full-text searchable**: Нет.
* **Analytics**: `GROUP BY` (день, неделя, месяц, квартал, год).
* **API representation**: `string` (ISO 8601 формат `YYYY-MM-DD`).

### 10. `datetime` (Дата и время)
* **Description**: Точная метка времени.
* **Storage**: `timestamptz` (сохраняется в UTC).
* **Validation**: аналогично `date`.
* **Filter operators**: аналогично `date`.
* **Sortable**: Да.
* **Full-text searchable**: Нет.
* **Analytics**: `GROUP BY` (с учетом таймзоны клиента).
* **API representation**: `string` (ISO 8601 формат `YYYY-MM-DDTHH:mm:ssZ`).

### 11. `time` (Время)
* **Description**: Время суток без привязки к дате. Часы работы, расписания.
* **Storage**: `time`.
* **Validation**: `min_time`, `max_time`.
* **Filter operators**: `eq`, `gt`, `lt`, `gte`, `lte`, `between`.
* **Sortable**: Да.
* **Full-text searchable**: Нет.
* **Analytics**: Нет.
* **API representation**: `string` (`HH:mm:ss`).

---

## Selection Types (Выбор из списков)

### 12. `select` (Список)
* **Description**: Выбор одного значения из предустановленного списка.
* **Storage**: `varchar(100)` (хранится `option_key`).
* **Validation**: Проверка наличия ключа в `field_option_values`.
* **Filter operators**: `eq`, `not_eq`, `in`, `not_in`, `is_empty`.
* **Sortable**: Да (по `sort_order` опций, а не по алфавиту).
* **Full-text searchable**: Нет.
* **Analytics**: `GROUP BY`, `COUNT`.
* **API representation**: `string` (`option_key`).

### 13. `multi_select` (Множественный выбор)
* **Description**: Выбор нескольких значений из списка.
* **Storage**: `JSONB` (массив `option_key` строк: `["opt1", "opt2"]`).
* **Validation**: `min_selections`, `max_selections`.
* **Filter operators**: `contains_any`, `contains_all`, `is_empty`, `is_not_empty`.
* **Sortable**: Нет.
* **Full-text searchable**: Нет.
* **Analytics**: `GROUP BY` (с разворачиванием массива - unnest).
* **API representation**: `array` of `strings`.

### 14. `radio` (Радиокнопка)
* **Description**: Аналог `select`, но в UI отображается как набор радиокнопок (Radio group).
* **Storage**: `varchar(100)`.
* *(Остальные характеристики идентичны `select`)*

### 15. `checkbox_group` (Группа чекбоксов)
* **Description**: Аналог `multi_select`, но в UI отображается как группа чекбоксов.
* **Storage**: `JSONB`.
* *(Остальные характеристики идентичны `multi_select`)*

### 16. `status` (Статус)
* **Description**: Специальный тип списка, определяющий состояние бизнес-сущности. Имеет цвет, порядок и может запускать триггеры/события.
* **Storage**: `varchar(100)`.
* **Validation**: валидация переходов по стейт-машине (если настроена).
* **Filter operators**: `eq`, `in`, `not_in`.
* **Sortable**: Да (по логическому порядку пайплайна).
* **Full-text searchable**: Нет.
* **Analytics**: `GROUP BY` (воронки, конверсии).
* **API representation**: `string` (`status_key`).
* **Special notes**: Обычно используется как главное поле состояния заказа, клиента, задачи.

### 17. `rating` (Рейтинг)
* **Description**: Оценка, визуализируемая звездами.
* **Storage**: `smallint`.
* **Validation**: шкала (обычно 1-5 или 1-10).
* **Filter operators**: `eq`, `gt`, `lt`, `gte`, `lte`, `between`.
* **Sortable**: Да.
* **Analytics**: `AVG`, `SUM`, `COUNT`.
* **API representation**: `number`.

---

## Contact Types (Контакты)

### 18. `phone` (Телефон)
* **Description**: Телефонный номер.
* **Storage**: `JSONB` `{ number: string, country_code: string, normalized: string }`.
* **Validation**: проверка формата (E.164) в зависимости от страны.
* **Filter operators**: `eq`, `contains`, `starts_with`, `is_empty`.
* **Sortable**: Нет.
* **Full-text searchable**: Да (по нормализованному номеру).
* **Analytics**: Нет.
* **API representation**: `object`.
* **Special notes**: В UI отображается с флагом страны и маской ввода.

### 19. `email` (E-mail)
* **Description**: Адрес электронной почты.
* **Storage**: `varchar(254)`.
* **Validation**: валидный email-формат, проверка уникальности (если задана).
* **Filter operators**: `eq`, `contains`, `starts_with`, `ends_with` (например, поиск по домену).
* **Sortable**: Да.
* **Full-text searchable**: Да.
* **Analytics**: `GROUP BY` (домен).
* **API representation**: `string`.

### 20. `url` (Ссылка)
* **Description**: Веб-ссылка.
* **Storage**: `text`.
* **Validation**: валидный URL.
* **Filter operators**: `eq`, `contains`, `is_empty`.
* **Sortable**: Да.
* **Full-text searchable**: Да.
* **API representation**: `string`.
* **Special notes**: В UI кликабельна, может отображать фавиконку.

---

## Location Types (Геолокация)

### 21. `address` (Адрес)
* **Description**: Структурированный физический адрес.
* **Storage**: `JSONB` `{ street: string, city: string, state: string, country: string, postal_code: string, formatted: string }`.
* **Validation**: обязательность отдельных компонентов адреса.
* **Filter operators**: `city_eq`, `country_eq`, `contains`, `is_empty`.
* **Sortable**: Нет (в целом), Да (по стране/городу).
* **Full-text searchable**: Да (по полю `formatted`).
* **Analytics**: `GROUP BY` (по городу, стране, региону).
* **API representation**: `object`.

### 22. `location` (Геолокация)
* **Description**: Координаты на карте.
* **Storage**: `JSONB` `{ lat: float, lng: float, address: string }` и опционально синхронизируется в колонку `geometry(Point, 4326)` PostGIS.
* **Validation**: валидные пределы lat/lng.
* **Filter operators**: `within_radius`, `bounding_box`, `is_empty`.
* **Sortable**: Да (по удаленности от заданной точки).
* **Analytics**: Кластеризация (heatmaps).
* **API representation**: `object`.

---

## Media Types (Медиа)

### 23. `file` (Файл)
* **Description**: Ссылка на загруженный файл (хранится в Storage/Files подсистеме).
* **Storage**: `JSONB` (массив `{ file_id: string, name: string, size: number }`).
* **Validation**: `max_size`, `allowed_extensions`, `max_files`.
* **Filter operators**: `is_empty`, `is_not_empty`.
* **Sortable**: Нет.
* **Full-text searchable**: Да (если настроено извлечение текста из документов).
* **API representation**: `array` of objects (URL для скачивания).

### 24. `image` (Изображение)
* **Description**: Изображение с автоматической генерацией миниатюр.
* **Storage**: `JSONB` (массив file_id с метаданными ширины/высоты).
* **Validation**: `max_size`, ограничения пропорций (aspect ratio).
* **Filter operators**: `is_empty`, `is_not_empty`.
* **Sortable**: Нет.
* **API representation**: `array` of objects (содержит ссылки на `original`, `thumb_small`, `thumb_large`).

---

## Visual Types (Визуальные поля)

### 25. `color` (Цвет)
* **Description**: Выбор цвета (Color Picker).
* **Storage**: `varchar(9)` (`#RRGGBB` или `#RRGGBBAA`).
* **Filter operators**: `eq`, `is_empty`.
* **API representation**: `string`.

---

## Relation Types (Связи сущностей)

*Все Relation поля ссылаются на другие записи в платформе и возвращают объекты при API запросах с `?expand=field_name`.*

### 26. `user` (Пользователь)
* **Description**: Ссылка на системного пользователя.
* **Storage**: `ULID` (FK to `users` table).
* **Filter operators**: `eq`, `not_eq`, `in`, `is_empty`.
* **Sortable**: Да (по имени).
* **API representation**: `string` (ID) или `object` (если expanded).

### 27. `employee` (Сотрудник)
* **Description**: Ссылка на карточку сотрудника в модуле HR.
* **Storage**: `ULID` (FK to `employees`).

### 28. `team` (Команда/Отдел)
* **Description**: Ссылка на подразделение/команду.
* **Storage**: `ULID` (FK to `teams`).

### 29. `company` (Компания)
* **Description**: Ссылка на Компанию (B2B CRM).
* **Storage**: `ULID` (FK to `companies`).
* **Special notes**: Виджет выбора с поиском по ИНН/названию.

### 30. `customer` (Клиент)
* **Description**: Ссылка на сторону сделки/заказа.
* **Storage**: Пара `customer_type` (`contact` | `company`) + `ULID`. Таблицы `customers` не существует: клиент — это роль CRM `Contact` или `Company` (`06-SOURCE-OF-TRUTH.md`), поэтому обычный внешний ключ неприменим.
* **Special notes**: Виджет выбора ищет одновременно по контактам и компаниям.

### 31. `product` (Товар)
* **Description**: Ссылка на Товар/Услугу каталога.
* **Storage**: `ULID` (FK to `products`).
* **Special notes**: При выборе отображает миниатюру товара.

### 32. `entity_relation` (Связь с сущностью - Polymorphic)
* **Description**: Полиморфная связь. Позволяет связать запись с ЛЮБОЙ другой сущностью в платформе (например, "Источник" = Заказ #123 или Клиент #456).
* **Storage**: `JSONB` `{ entity_type: string, entity_id: string }`.
* **Filter operators**: `eq` (по ID и типу).

### 33. `one_to_one` (Связь 1:1)
* **Description**: Строгая связь 1:1 между двумя кастомными/системными сущностями.
* **Storage**: Создается Foreign Key колонка или запись в `relation_definitions`.

### 34. `one_to_many` (Связь 1:M)
* **Description**: Связь один-ко-многим. Визуально это таблица или список дочерних записей внутри карточки родительской записи.
* **Storage**: Реализуется через FK на дочерней сущности. Данное поле является виртуальным (Read-only в контексте самой записи).

### 35. `many_to_many` (Связь M:M)
* **Description**: Связь многие-ко-многим.
* **Storage**: Генерируется скрытая промежуточная junction table.
* **Filter operators**: `contains`, `is_empty`.

---

## Computed Types (Вычисляемые поля)

### 36. `formula` (Формула)
* **Description**: Значение, вычисляемое на лету на основе других полей. Не может редактироваться вручную.
* **Storage**: Хранится конфигурация (строка формулы). Само значение либо вычисляется (в SQL View), либо кэшируется при `before_save`.
* **Validation**: Валидация синтаксиса формулы при сохранении поля.
* **Analytics**: Зависит от результирующего типа.
* **API representation**: Зависит от возвращаемого типа формулы (строка, число, дата).
* **Special notes**: Поддерживает функции `IF()`, `CONCAT()`, `DATE_DIFF()`, `ROUND()`, базовую математику.

### 37. `calculated` (Вычисляемое поле - Агрегация)
* **Description**: Агрегация данных из связанных таблиц. Например: "Сумма успешных заказов клиента".
* **Storage**: Кэшируется (сохраняется) асинхронно через систему событий (Event Bus).
* **Special notes**: Работает на основе `SUM()`, `COUNT()`, `MAX()`, `MIN()` по отношению к `one_to_many` связям.

### 38. `autonumber` (Автонумерация)
* **Description**: Автоматически генерируемый инкрементный номер.
* **Storage**: `varchar(100)`. Значение генерируется через Sequence (с учетом Tenant-изоляции).
* **API representation**: `string`.
* **Special notes**: Поддерживает шаблоны `ORD-{YYYY}-{seq}`, уникален в рамках таблицы и Tenant.

---

## Special Types (Служебные)

### 39. `json` (JSON данные)
* **Description**: Чистый JSON-блок данных. Используется для интеграций (вебхуки, внешние ID, сложные payload-ы).
* **Storage**: `JSONB`.
* **Filter operators**: `is_empty`, `is_not_empty`, `json_path_eq`.
* **Sortable**: Нет.
* **API representation**: `object` / `array`.
* **Special notes**: Не отображается в стандартном Field Builder для конечных пользователей, доступен только администраторам и API-интеграциям.

---

## Type Extensibility (Расширяемость)

Архитектура `Module SDK` позволяет плагинам и микросервисам регистрировать собственные, специфичные типы полей. 

Пример регистрации поля "Штрихкод" сторонним модулем WMS (Warehouse Management):

```typescript
import { FieldTypeRegistry } from '@business-platform/core';
import { barcodeFormatValidator } from './validators';
import { BarcodeInputComponent, BarcodeDisplayComponent } from './ui';

FieldTypeRegistry.register({
  key: 'barcode',
  displayName: 'Штрихкод',
  storage: 'text',
  validators: [barcodeFormatValidator],
  renderInput: BarcodeInputComponent,
  renderValue: BarcodeDisplayComponent,
  filterOperators: ['eq', 'starts_with', 'ends_with'],
  sortable: true,
  searchable: true,
  analytics: ['COUNT']
});
```

---

## Summary Table (Сводная таблица)

| Type Key | Name (RU) | Storage | Sortable | Filterable | Full-text Search | Analytics |
|----------|-----------|---------|----------|------------|------------------|-----------|
| `text` | Текст | varchar | Yes | Yes | Yes | COUNT |
| `long_text` | Длинный текст | text | No | Yes | Yes | COUNT |
| `rich_text` | Форматированный текст | JSONB | No | Yes | Yes | COUNT |
| `integer` | Целое число | integer | Yes | Yes | No | SUM, AVG, MIN, MAX |
| `decimal` | Дробное число | numeric | Yes | Yes | No | SUM, AVG, MIN, MAX |
| `money` | Деньги | JSONB | Yes | Yes | No | SUM, AVG, MIN, MAX |
| `percentage` | Процент | numeric | Yes | Yes | No | AVG, MIN, MAX |
| `boolean` | Да / Нет | boolean | Yes | Yes | No | COUNT(true) |
| `date` | Дата | date | Yes | Yes | No | GROUP BY (period) |
| `datetime` | Дата и время | timestamptz | Yes | Yes | No | GROUP BY (period) |
| `time` | Время | time | Yes | Yes | No | None |
| `select` | Список | varchar | Yes | Yes | No | GROUP BY, COUNT |
| `multi_select` | Несколько значений | JSONB | No | Yes | No | GROUP BY (unnest) |
| `radio` | Радиокнопка | varchar | Yes | Yes | No | GROUP BY, COUNT |
| `checkbox_group` | Группа чекбоксов | JSONB | No | Yes | No | GROUP BY (unnest) |
| `status` | Статус | varchar | Yes | Yes | No | GROUP BY, Funnel |
| `rating` | Рейтинг | smallint | Yes | Yes | No | AVG, SUM |
| `phone` | Телефон | JSONB | No | Yes | Yes | None |
| `email` | E-mail | varchar | Yes | Yes | Yes | GROUP BY |
| `url` | Ссылка (URL) | text | Yes | Yes | Yes | None |
| `address` | Адрес | JSONB | No | Yes | Yes | GROUP BY |
| `location` | Геолокация | JSONB/PostGIS| Yes | Yes (Radius) | No | Clusters |
| `file` | Файл | JSONB | No | Yes (Empty)| Yes (Meta) | None |
| `image` | Изображение | JSONB | No | Yes (Empty)| No | None |
| `color` | Цвет | varchar | No | Yes | No | None |
| `user` | Пользователь | ULID (FK) | Yes | Yes | No | GROUP BY |
| `employee` | Сотрудник | ULID (FK) | Yes | Yes | No | GROUP BY |
| `team` | Команда/Отдел | ULID (FK) | Yes | Yes | No | GROUP BY |
| `company` | Компания | ULID (FK) | Yes | Yes | No | GROUP BY |
| `customer` | Клиент | ULID (FK) | Yes | Yes | No | GROUP BY |
| `product` | Товар | ULID (FK) | Yes | Yes | No | GROUP BY |
| `entity_relation`| Связь с сущностью | JSONB | No | Yes | No | GROUP BY |
| `one_to_one` | Связь 1:1 | FK / Meta | Yes | Yes | No | None |
| `one_to_many`| Связь 1:M | Virtual | No | Yes (Has) | No | Calculated |
| `many_to_many` | Связь M:M | Junction | No | Yes | No | None |
| `formula` | Формула | Config | Yes* | Yes* | No | Variable |
| `calculated` | Вычисляемое поле | Cached | Yes | Yes | No | Variable |
| `autonumber` | Автонумерация | varchar | Yes | Yes | Yes | None |
| `json` | JSON данные | JSONB | No | Yes (Path)| No | None |

*\* Зависит от результирующего типа формулы.*
