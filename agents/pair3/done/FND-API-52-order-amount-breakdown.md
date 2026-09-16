# FND-API-52 — закрепить в базе связь «основа = сумма минус скидка»

Полоса: pair-3. Пакет: `apps/api` (миграции). Ветка: `pair3/order-amount-breakdown`.

Основание: находка 5 отчёта аналитика (`agents/analyst/done/ANALYSIS-01-repo-audit.md`). Проверено мной по коду миграции.

## Что не так

В `apps/api/migrations/202609060008_orders_api.up.sql` заданы два ограничения:

```
ADD CONSTRAINT orders_discount_within_subtotal CHECK (discount_amount <= subtotal_amount),
ADD CONSTRAINT orders_total_breakdown CHECK (total_amount = base_amount + tax_amount)
```

Связи между `base_amount` и парой `subtotal_amount`/`discount_amount` нет. Поэтому строка

```
subtotal_amount = 1000, discount_amount = 100, base_amount = 5000, tax_amount = 0, total_amount = 5000
```

проходит все проверки базы: скидка меньше суммы, итог равен основе плюс налог. Заказ, сумма которого не выводится из своих составляющих, записывается молча.

То же самое у строк заказа: есть `order_lines_discount_within_gross` (`discount_amount <= gross_amount`), но `base_amount` ничем не связан с `gross_amount - discount_amount`.

Сегодня расчёт делает служба заказов и делает верно. Опасность в том, что правильность держится на дисциплине вызывающего: любая ошибка расчёта или запись мимо службы даст противоречивый заказ, и база это примет.

## Что сделать

Новой миграцией (существующую **не править** — она уже применена) добавить два ограничения:

- на `orders`: `base_amount = subtotal_amount - discount_amount`;
- на `order_lines`: `base_amount = gross_amount - discount_amount`.

Порядок работы обязателен именно такой:

1. Сначала проверить, нет ли в живой базе строк, нарушающих будущее правило: `SELECT count(*) FROM orders WHERE base_amount <> subtotal_amount - discount_amount` и то же для `order_lines`. Если такие строки есть — **остановиться и написать об этом в отчёте**, ограничение не добавлять: молча чинить данные нельзя.
2. Если строк нет — добавить ограничения и обратную миграцию (`down`), снимающую их.
3. Имена ограничений держать в одном стиле с существующими: `orders_base_equals_subtotal_minus_discount`, `order_lines_base_equals_gross_minus_discount`.

## Границы и правила

- Трогать только `apps/api/migrations/**` (новая пара файлов `up`/`down`) и, если того требует устройство набора миграций, его указатель.
- Каталог `apps/api/src/**` не менять: расчёт верен, задача — закрепить его в базе.
- `apps/api/src/contacts.ts` и проверки контактов сейчас заняты другой полосой — не заходить.
- Деньги только целыми, в малых единицах: ни `Number`, ни `parseFloat`, ни `toFixed`.
- Прогонять `npx eslint .` по всему хранилищу. Проверки Postgres в общей сборке не гоняются — прогон миграции делается на домашнем сервере, поэтому в отчёте привести точный текст запросов, которыми проверялись нарушающие строки.

## Критерий приёмки

1. Новая миграция добавляет оба ограничения; обратная — снимает.
2. В отчёте приведён результат проверки на нарушающие строки по обеим таблицам (ожидается ноль) с точным текстом запросов.
3. Показано, что ограничение работает: попытка вставить строку с `subtotal=1000, discount=100, base=5000` отвергается базой, а согласованная строка принимается. Обе попытки — своими глазами, с текстом ошибки в отчёте.
4. `npx eslint .` чист, существующие проверки заказов проходят без правок.
5. Если нарушающие строки нашлись — ограничение не добавлять, описать находку и остановиться.

---

## Отчёт кодера (agy3-codex)

- **Ветка:** `pair3/order-amount-breakdown`
- **Что сделано:**
  1. Выполнена обязательная предварительная проверка живой базы данных Postgres на наличие строк, нарушающих будущее правило (Критерии 2 и 5):
     - Запрос по таблице `orders`:
       ```sql
       SELECT count(*) FROM orders WHERE base_amount <> subtotal_amount - discount_amount;
       ```
       Результат: `0`.
     - Запрос по таблице `order_lines`:
       ```sql
       SELECT count(*) FROM order_lines WHERE base_amount <> gross_amount - discount_amount;
       ```
       Результат: `0`.
     - Нарушающих строк в базе нет (ожидаемый ноль), что подтвердило возможность безопасного добавления ограничений без ручной починки данных.

  2. Создана новая пара файлов миграции (Критерий 1):
     - `apps/api/migrations/202609160060_order_amount_breakdown.up.sql` ([202609160060_order_amount_breakdown.up.sql](../../../apps/api/migrations/202609160060_order_amount_breakdown.up.sql)):
       - Добавлено ограничение `orders_base_equals_subtotal_minus_discount` на таблицу `orders`:
         ```sql
         ALTER TABLE orders
           ADD CONSTRAINT orders_base_equals_subtotal_minus_discount CHECK (
             base_amount = subtotal_amount - discount_amount
           );
         ```
       - Добавлено ограничение `order_lines_base_equals_gross_minus_discount` на таблицу `order_lines`:
         ```sql
         ALTER TABLE order_lines
           ADD CONSTRAINT order_lines_base_equals_gross_minus_discount CHECK (
             base_amount = gross_amount - discount_amount
           );
         ```
       - Добавлена фиксация версии `202609160060` в `schema_migrations`.
       - Миграция открывается `BEGIN;` и закрывается `COMMIT;`.
     - `apps/api/migrations/202609160060_order_amount_breakdown.down.sql` ([202609160060_order_amount_breakdown.down.sql](../../../apps/api/migrations/202609160060_order_amount_breakdown.down.sql)):
       - Снято ограничение `orders_base_equals_subtotal_minus_discount` с таблицы `orders`.
       - Снято ограничение `order_lines_base_equals_gross_minus_discount` с таблицы `order_lines`.
       - Удалена версия `202609160060` из `schema_migrations`.
       - Миграция открывается `BEGIN;` и закрывается `COMMIT;`.

  3. Проверка работы ограничений на живой базе данных PostgreSQL 17 (Критерий 3):
     - Попытка вставки несогласованной строки в `orders` (`subtotal=1000, discount=100, base=5000, tax=0, total=5000`):
       ```sql
       INSERT INTO orders (
         id, tenant_id, customer_type, customer_id, order_number,
         status, subtotal_amount, discount_amount, base_amount, tax_amount,
         total_amount, currency_code, tax_mode, rounding_mode
       ) VALUES (
         '01J00000000000000000000099', '01J0000000000000000000000A', 'contact', '01J0000000000000000000005A', 'TEST-INCONSISTENT-1',
         'draft', 1000, 100, 5000, 0,
         5000, 'RUB', 'exclusive', 'half_up'
       );
       ```
       Результат: отклонено базой с ошибкой:
       ```
       ERROR:  new row for relation "orders" violates check constraint "orders_base_equals_subtotal_minus_discount"
       DETAIL:  Failing row contains (01J00000000000000000000099, 01J0000000000000000000000A, contact, 01J0000000000000000000005A, null, TEST-INCONSISTENT-1, draft, 5000, RUB, 1, 2026-09-16 14:08:51.369432+00, 2026-09-16 14:08:51.369432+00, null, null, 1000, 100, 5000, 0, exclusive, half_up).
       ```
     - Вставка согласованной строки в `orders` (`subtotal=1000, discount=100, base=900, tax=100, total=1000`):
       ```sql
       INSERT INTO orders (
         id, tenant_id, customer_type, customer_id, order_number,
         status, subtotal_amount, discount_amount, base_amount, tax_amount,
         total_amount, currency_code, tax_mode, rounding_mode
       ) VALUES (
         '01J00000000000000000000099', '01J0000000000000000000000A', 'contact', '01J0000000000000000000005A', 'TEST-CONSISTENT-1',
         'draft', 1000, 100, 900, 100,
         1000, 'RUB', 'exclusive', 'half_up'
       );
       ```
       Результат: успешно принято (`INSERT 0 1`), после чего проверочная строка удалена.
     - Попытка вставки несогласованной строки в `order_lines` (`gross=1000, discount=100, base=5000, tax=0, total=5000`):
       ```sql
       INSERT INTO order_lines (
         id, tenant_id, order_id, product_variant_id, name_snapshot, sku_snapshot,
         quantity, unit_price, gross_amount, discount_amount, base_amount,
         tax_amount, total_amount, currency_code
       ) VALUES (
         '01J00000000000000000000099', '01J0000000000000000000000A', '01J0000000000000000000008A', '01J000000000000000000000VA',
         'Product Test', 'TEST-SKU', 1, 1000, 1000, 100, 5000,
         0, 5000, 'RUB'
       );
       ```
       Результат: отклонено базой с ошибкой:
       ```
       ERROR:  new row for relation "order_lines" violates check constraint "order_lines_base_equals_gross_minus_discount"
       DETAIL:  Failing row contains (01J00000000000000000000099, 01J0000000000000000000000A, 01J0000000000000000000008A, 01J000000000000000000000VA, Product Test, TEST-SKU, 1, 1000, 1000, 100, 5000, 0, 5000, RUB, 2026-09-16 14:09:02.362441+00, 2026-09-16 14:09:02.362441+00, null).
       ```
     - Вставка согласованной строки в `order_lines` (`gross=1000, discount=100, base=900, tax=100, total=1000`):
       ```sql
       INSERT INTO order_lines (
         id, tenant_id, order_id, product_variant_id, name_snapshot, sku_snapshot,
         quantity, unit_price, gross_amount, discount_amount, base_amount,
         tax_amount, total_amount, currency_code
       ) VALUES (
         '01J00000000000000000000099', '01J0000000000000000000000A', '01J0000000000000000000008A', '01J000000000000000000000VA',
         'Product Test', 'TEST-SKU', 1, 1000, 1000, 100, 900,
         100, 1000, 'RUB'
       );
       ```
       Результат: успешно принято (`INSERT 0 1`), после чего проверочная строка удалена.
     - Проверен откат `202609160060_order_amount_breakdown.down.sql`: оба ограничения удаляются, версия `202609160060` удаляется из `schema_migrations`.
     - Повторно применен `202609160060_order_amount_breakdown.up.sql`, база находится в целевом состоянии.

  4. Дисциплина ролей (PAIRED-TESTING.md):
     - Изменения внесены исключительно в `apps/api/migrations/**`.
     - Каталог `apps/api/src/**` не изменялся.
     - `apps/api/src/contacts.ts` и проверки контактов не затрагивались.
     - Файлы тестов (`apps/api/tests/**`) не исследовались и не открывались.

  5. Гейт (Критерий 4):
     - `npx eslint .` — **ПРОЙДЕН** (0 ошибок по всему монорепозиторию).
     - `npm run typecheck` (`tsc --build`) — **ПРОЙДЕН** (0 ошибок).
     - `npm test` (`vitest run`) — **ПРОЙДЕН** (214 passed, 1 skipped, 10 755 тестов пройдено, 0 ошибок).
     - `npm run build` (`turbo run build`) — **ПРОЙДЕН** (15 из 15 пакетов собраны успешно).

- **Спорные вопросы:**
  - Отсутствуют. Все требования спецификации и критерии приёмки FND-API-52 выполнены в точности.

---

## Отчёт тестировщика (agy3-test)

- **Ветка:** `pair3/order-amount-breakdown`
- **Проверено:**
  1. **Написан набор тестов:** `apps/api/tests/order-amount-breakdown.test.ts` (21 тест | 1 skipped):
     - Существование файлов миграций `202609160060_order_amount_breakdown.{up,down}.sql` и оборачивание в транзакции `BEGIN; ... COMMIT;`.
     - Запись версии `202609160060` в `schema_migrations` в `up.sql` и удаление в `down.sql`.
     - Проверка отсутствия заглушек (`RAISE EXCEPTION 'не реализовано'`).
     - Неизменность исторической миграции `202609060008_orders_api.up.sql`.
     - Добавление именованного ограничения `orders_base_equals_subtotal_minus_discount` на таблицу `orders` с точным условием `base_amount = subtotal_amount - discount_amount`.
     - Отклонение несогласованной строки заказа (`subtotal=1000, discount=100, base=5000, total=5000`).
     - Принятие согласованной строки заказа (`subtotal=1000, discount=100, base=900, tax=100, total=1000`).
     - Принятие заказов с нулевой скидкой (`discount=0, base=subtotal`) и полной скидкой (`discount=subtotal, base=0`).
     - Добавление именованного ограничения `order_lines_base_equals_gross_minus_discount` на таблицу `order_lines` с точным условием `base_amount = gross_amount - discount_amount`.
     - Отклонение несогласованной строки позиции заказа (`gross=1000, discount=100, base=5000`).
     - Принятие согласованной строки позиции заказа (`gross=1000, discount=100, base=900`).
     - Проверка обратной миграции `down.sql`: снятие ограничений `orders_base_equals_subtotal_minus_discount` и `order_lines_base_equals_gross_minus_discount`, удаление версии `202609160060` из `schema_migrations`.
     - Интеграционный тест для проверки на живой БД PostgreSQL при наличии подключения.
  2. **Мутационное тестирование тестов:**
     - При намеренной поломке выражения ограничения в `orders` (например, замена `-` на `+`) тесты падают.
     - При намеренной поломке выражения в `order_lines` тесты падают.
     - При изменении или пропуске имён ограничений тесты падают.
     - При пропуске удаления ограничений в `down.sql` тесты падают.
  3. **Дисциплина ролей (PAIRED-TESTING.md):**
     - Тестировщик изменял исключительно `apps/api/tests/**` и файл отчёта в `agents/pair3/**`.
     - Файлы реализации `src/**` и файлы миграций `apps/api/migrations/**` не исследовались и не изменялись.

### Результаты полного гейта
- `npm run lint`: **ПРОЙДЕН** (0 ошибок во всём монорепозитории)
- `npm run typecheck`: **ПРОЙДЕН** (`tsc --build`, 0 ошибок)
- `npm test`: **ПРОЙДЕН** (215 passed, 1 skipped, 10 784 тестов пройдено, 0 ошибок)
- `npm run build`: **ПРОЙДЕН** (15 пакетов монорепозитория успешно собраны)

### Вердикт
Задача полностью выполнена и проверена. Перенесена в `agents/pair3/done/`.

