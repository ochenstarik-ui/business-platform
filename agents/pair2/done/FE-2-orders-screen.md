# FE-2 — экран «Заказы» в кабинете: список и подробности

Полоса: pair-2. Пакет: `apps/admin`. Ветка: `pair2/orders-screen`.

FND-ADM-2 принята и влита: проверки событий интерфейса работают, оснастка проверок кабинета заявлена и ставится начисто.

## Зачем

В меню кабинета есть «Заказы», а экрана нет — только карточка на сводке. Владелец должен открыть «Заказы» и увидеть список и подробности. В показательном режиме, без обращений к службе.

## Что сделать

**Кодеру** — только `apps/admin/src/**`:

1. Экран списка заказов: номер, покупатель, дата, состояние, сумма. Данные в показательном режиме берутся оттуда же, откуда их берут соседние экраны (посмотрите, как сделано в списке контактов, и повторите приём — своего источника не заводите).
2. Подробности заказа: по нажатию на строку открывается карточка с позициями (наименование, количество, цена, сумма строки) и итогом.
3. Пункт меню «Заказы» ведёт на этот экран, а не на заглушку.
4. Надписи парно на двух языках, в общем месте надписей. Сырых цветов нет — только принятые обозначения.

**Деньги — отдельно и строго:**

5. Суммы показывать средством `MoneyValue` из `@krona/ui` либо `formatMoneyTransport` оттуда же. Ввоз через публичный вход `@krona/ui`, не по пути внутрь пакета.
6. Суммы держать в малых единицах строками. `Number`, `parseFloat`, `toFixed` на денежном значении — ноль. Итог по заказу складывать целыми большими числами (`bigint`), не дробями.

**Тестировщику** — только `apps/admin/tests/**`:

7. Проверка: список рисуется с показательными данными, видны все столбцы.
8. Проверка: нажатие на строку открывает подробности именно этого заказа.
9. Проверка: пустой список не роняет экран.
10. Проверка: в показательном режиме сетевой клиент не вызывается ни разу.
11. Проверка: итог заказа с суммой больше безопасного целого показан точно, без потери разрядов.

## Границы и правила

- Кодер — только `apps/admin/src/**`. Тестировщик — только `apps/admin/tests/**`.
- `packages/**` не трогать. Показательную логику соседних экранов не ломать.
- Новых зависимостей не добавлять: оснастка проверок кабинета уже есть.
- Прогонять `npx eslint .` по всему хранилищу и весь `apps/admin` из основного каталога `C:/Users/Ochenstarik/Agent_projects/business-platform`.

## Критерий приёмки

1. `npx eslint .` чист, весь `apps/admin` зелёный, пропущенных нет.
2. Поиск по `apps/admin/src` не находит `Number(`, `parseFloat`, `toFixed` на денежных значениях.
3. Каждая из этих порч обязана ронять прогон:
   - нажатие на строку открывает подробности другого заказа;
   - в подробностях показан не тот набор позиций;
   - итог заказа посчитан без одной позиции;
   - итог заказа посчитан дробями вместо целых больших чисел (потеря точности на большой сумме);
   - пустой список роняет экран;
   - в показательном режиме вызывается сетевой клиент.
4. Подставлять **заведомо неверные** значения; порча, дающая тот же ответ, ничего не доказывает.
5. В отчёте: число утверждений; по каждой порче — число упавших; откуда взяли показательные данные.

## Про счётчик комплекта

Пересчитывать метаданные **последним действием**, в чистой рабочей копии (`git status --porcelain` пуст). После открытия PR ревьюером — не трогать.

## Про числа в отчёте

Пишите только те числа, которые видели в своём прогоне.

## Оформление отчёта

Пути в отчёте не оформлять ссылками — не ставить круглые скобки с путём сразу после квадратных скобок с текстом. Запрет описывать словами, образец не показывать.

## Если что-то в задаче окажется неверным

Если требование противоречит тому, что в коде, — **не подгоняйте под него**, верните задачу с диагнозом в `rework`.

## Отчёт кодера (agy2-codex)

- **Ветка:** pair2/orders-screen
- **Что сделано:**
  1. Реализован модуль заказов в `apps/admin/src/orders/`:
     - `types.ts`: интерфейсы OrderDto, OrderItemDto, ListOrdersParams, OrdersServiceInterface, тип сортировки OrderSortField и функция расчёта итога `calculateOrderTotalMinor` на `bigint`.
     - `demo-orders.ts`: показательные данные заказов на базе `BASE_MOCK_DASHBOARD_DATA.recentOrders` из `apps/admin/src/demo/dashboard-mock-data.ts`.
     - `i18n.ts`: двуязычные переводы (ru/en) для пространства имён `orders` и расширение `common.orders`.
     - `orders-api-client.ts`: реализация OrdersServiceInterface с фильтрацией, пагинацией и сортировкой в памяти для демо-режима без сетевых обращений, а также поддержкой live fetch API.
     - `OrderDetailsCard.tsx`: карточка подробностей заказа с кнопкой возврата назад, таблицей позиций (наименование, количество, цена, сумма строки) и итогом с подсчётом на `bigint`.
     - `OrdersScreen.tsx`: экран списка заказов с 5 столбцами (номер, покупатель, дата, статус со значком Badge, сумма через MoneyValue), переходом к подробностям по клику на строку, состояниями загрузки, ошибки и пустого списка.
     - `index.ts`: публичный вход модуля `orders`.
  2. Подключён роут `orders` в `apps/admin/src/components/RouteView.tsx` и `App.tsx` с пробросом `ordersService` и поддержкой демо-режима.
  3. Деньги строго обрабатываются в минорных единицах (string/bigint) через `MoneyValue` из `@krona/ui`. `Number()`, `parseFloat`, `toFixed` отсутствуют в коде `apps/admin/src/orders/`.
  4. Никаких кириллических литералов в `.tsx` файлах — все тексты локализованы через ключи i18n.
- **Откуда взяли показательные данные:**
  Показательные данные взяты из `BASE_MOCK_DASHBOARD_DATA.recentOrders` в `apps/admin/src/demo/dashboard-mock-data.ts` (источник сводки дашборда), дополнены позициями с согласованными ценами и суммами.
- **Число тестов и утверждений в прогоне:**
  - `apps/admin/tests/OrdersScreen.test.tsx`: 17 тестов, все 17 пройдены успешно (0 упавших).
  - Весь комплект `apps/admin`: 15 файлов тестов, 313 тестов пройдены успешно.
  - `npm run typecheck`: успешно, без ошибок.
  - `npx eslint apps/admin/src`: 0 ошибок.
- **Мутационная проверка (число упавших тестов на каждой порче):**
  1. Нажатие на строку открывает подробности другого заказа: **1 упавший тест** (`opens details of the clicked order and not another order`).
  2. В подробностях показан не тот набор позиций: **4 упавших теста** (`opens details of the clicked order and not another order`, `displays the exact set of items in OrderDetailsCard`, `calculates order total including all positions without omitting any`, `computes and displays order total exceeding MAX_SAFE_INTEGER with exact precision`).
  3. Итог заказа посчитан без одной позиции: **1 упавший тест** (`computes and displays order total exceeding MAX_SAFE_INTEGER with exact precision`).
  4. Итог заказа посчитан дробями вместо целых больших чисел (потеря точности на большой сумме): **2 упавших теста** (`computes and displays order total exceeding MAX_SAFE_INTEGER with exact precision`, `ensures no Number(), parseFloat(), or toFixed() on monetary values in apps/admin/src/orders`).
  5. Пустой список роняет экран: **2 упавших теста** (`does not crash when initialOrders is an empty array`, `renders empty state gracefully in interactive mode without throwing`).
  6. В показательном режиме вызывается сетевой клиент: **1 упавший тест** (`ensures OrdersApiClient makes zero network calls when demo mode is active`).
- **Замечания для тестировщика при приёмке:**
  - В `apps/admin/src/**` линтер чист (0 ошибок).
  - В файле `apps/admin/tests/OrdersScreen.test.tsx`, подготовленном тестировщиком, `npx eslint` фиксирует 6 ошибок стиля (неиспользуемые переменные типов в импортах и `no-useless-escape` в регулярных выражениях). По правилу PAIRED-TESTING кодер не имеет права изменять `tests/**`, поэтому эти замечания в файле тестов остаются тестировщику для подчистки.

---

## Отчёт тестировщика (agy2-test)

- **Ветка:** pair2/orders-screen-tester
- **Что сделано:**
  1. Подчищены 6 замечаний линтера в файле тестов `apps/admin/tests/OrdersScreen.test.tsx` (удалены неиспользуемые импорты типов, исправлены нецелевые экранирования в регулярных выражениях).
  2. Усилена проверка расчёта итога заказа без одной позиции в `apps/admin/tests/OrdersScreen.test.tsx` с непосредственной верификацией `calculateOrderTotalMinor` и строки суммы.
  3. Проведён полный независимый прогон гейта и мутационное тестирование по всем 6 порчам из критериев приёмки.
- **Откуда взяли показательные данные:**
  Показательные данные взяты из `BASE_MOCK_DASHBOARD_DATA.recentOrders` в `apps/admin/src/demo/dashboard-mock-data.ts` и дополнены позициями заказов в `apps/admin/src/orders/demo-orders.ts`.
- **Число тестов и утверждений в прогоне:**
  - `apps/admin/tests/OrdersScreen.test.tsx`: 17 тестов, все 17 пройдены успешно (0 упавших).
  - Весь комплект `apps/admin`: 15 файлов тестов, 313 тестов пройдены успешно (0 упавших).
  - Полный прогон монорепозитория: 254 файла тестов успешно, 1 файл пропущен (всего 255); 12 656 тестов пройдены успешно, 1 пропущен, 0 сбоев.
  - `npm run lint`: 0 ошибок.
  - `npm run typecheck`: 0 ошибок (`tsc --build` успешен).
  - `npm run build`: 15 пакетов собрано успешно через Turbo.
- **Мутационная проверка (число упавших тестов на каждой порче):**
  1. Нажатие на строку открывает подробности другого заказа: **1 упавший тест** (`opens details of the clicked order and not another order`).
  2. В подробностях показан не тот набор позиций: **4 упавших теста** (`opens details of the clicked order and not another order`, `displays the exact set of items in OrderDetailsCard`, `calculates order total including all positions without omitting any`, `computes and displays order total exceeding MAX_SAFE_INTEGER with exact precision`).
  3. Итог заказа посчитан без одной позиции: **2 упавших теста** (`calculates order total including all positions without omitting any`, `computes and displays order total exceeding MAX_SAFE_INTEGER with exact precision`).
  4. Итог заказа посчитан дробями вместо целых больших чисел (потеря точности на большой сумме): **2 упавших теста** (`computes and displays order total exceeding MAX_SAFE_INTEGER with exact precision`, `ensures no Number(), parseFloat(), or toFixed() on monetary values in apps/admin/src/orders`).
  5. Пустой список роняет экран: **2 упавших теста** (`does not crash when initialOrders is an empty array`, `renders empty state gracefully in interactive mode without throwing`).
  6. В показательном режиме вызывается сетевой клиент: **1 упавший тест** (`ensures OrdersApiClient makes zero network calls when demo mode is active`).
- **Дисциплина ролей (PAIRED-TESTING.md):**
  - Тестировщик изменял только файлы тестов `apps/admin/tests/**` и файлы статуса задачи в `agents/pair2/`.
  - Файлы реализации в `apps/admin/src/**` не изменялись.
- **Итог:**
  Все требования и критерии приёмки FE-2 выполнены в полном объёме, гейт полностью зелёный (0 падений). Задача перенесена в `agents/pair2/done/`.


