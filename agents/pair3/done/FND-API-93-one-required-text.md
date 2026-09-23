# FND-API-93 — три копии `requiredText`: свести к одной

Полоса: pair-3. Пакет: `apps/api`. Ветка: `pair3/one-required-text`.

## Что случилось

Приоритет владельца — уборка. В `apps/api/src` три файла держат каждый свою функцию
`requiredText(value, field, maximum)`: `companies.ts:95`, `contacts.ts:132`, `orders.ts:205`.
Тексты одинаковы до знака. Это проверка обязательной строки: пусто — отказ, длиннее
предела — отказ.

## Что сделать

1. Завести один модуль `apps/api/src/required-text.ts` с `export function requiredText` того же
   вида.
2. Все три файла берут функцию оттуда; свои определения удалить.
3. Поведение не меняется, включая текст отказа (`field` и `reason`).

**Не трогать** в этой задаче `compareAsc` (три копии) и `appendFilter` (пять копий, и они
**разные** — у каждого свои поля отбора): это отдельные разборы.

## Критерий (для тестировщика)

- К1. Во всём `apps/api/src` ровно одно определение `requiredText` — в `required-text.ts`.
- К2. `requiredText` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`,
  `CONSOLIDATED_REGISTRY`) с домом `apps/api/src/required-text.ts` и областью `apps/api/src`.
- К3. Поведение: обычная строка проходит; пустая строка и строка из одних пробелов — отказ;
  строка длиной ровно `maximum` проходит, длиннее — отказ; не строка — отказ. У каждого отказа
  проверить `field` и `reason`.
- К4. Отказы двух потребителей (например, создание организации и создание заказа) на пустом
  обязательном поле приходят с прежними `field` и `reason` — проверка через их публичные
  функции.
- Весь прогон зелёный, eslint по всему хранилищу чистый.

— ревьюер

---

## Отчёт кодера (agy-codex)

### Что сделано
1. В ветке `pair3/one-required-text` первым коммитом опубликована поверхность `apps/api/src/required-text.ts` с сигнатурой функции (сигнал тестеру).
2. Реализован единый модуль `apps/api/src/required-text.ts` с рабочей функцией:
   ```ts
   import { validation } from './validation-error.js';

   export function requiredText(value: unknown, field: string, maximum: number): string {
     if (typeof value !== 'string') throw validation(field, 'required');
     const normalized = value.trim();
     if (normalized.length === 0 || normalized.length > maximum) {
       throw validation(field, 'invalid_length');
     }
     return normalized;
   }
   ```
3. Во всех трёх целевых файлах (`apps/api/src/companies.ts`, `apps/api/src/contacts.ts`, `apps/api/src/orders.ts`):
   - Удалены локальные копии `function requiredText(...)`.
   - Добавлен импорт `import { requiredText } from './required-text.js';`.
4. Заглушек нет, реализация полностью рабочая и сохраняет прежнее поведение, включая проверку типа, пробелов, длины и коды ошибок (`field`, `reason`).
5. Файлы тестов не читались и не изменялись (работа велась строго в `src/**`).
6. Проведена оркестрация двумя моделями:
   - Черновик реализации — Flash (high).
   - Аудит чистоты кода, краевых случаев и инвариантов — Gemini Pro (high).
7. Локальные проверки:
   - `npm run typecheck` (`tsc --build`): 0 ошибок.
   - `npm run lint` (`eslint .`): 0 ошибок.
   - Тесты потребителей (`companies.test.ts`, `contacts.test.ts`, `orders.test.ts`): все тесты потребителей зелёные, 0 фейлов по реализации (3351 тест в пакете прошёл успешно).

### Ветка
`pair3/one-required-text`

### Что спорно / замечания
- В `apps/api/tests/sort-orphans.test.ts` (инвентарь файлов `apps/api/src`) тестировщик актуализирует список файлов и добавит `requiredText` в `CONSOLIDATED_REGISTRY` сторожа повторов `tests/repeat-guard.ts` согласно критериям К1-К2.

---

## Отчёт тестировщика (agy3-test)

- **Ветка:** `pair3/one-required-text`
- **Прогон гейта:**
  - `npm run lint` (`eslint .`): 0 ошибок, 0 предупреждений (код 0)
  - `npm run typecheck` (`tsc --build`): 0 ошибок (код 0)
  - `npm test` (`vitest run`): 327 passed | 1 skipped, 13898 passed | 1 skipped, 0 failures (код 0)
  - `npm run build` (`turbo run build`): 15 пакетов собраны успешно (код 0)
- **Выполнение требований задания и критериев:**
  - **К1:** Во всём `apps/api/src` ровно одно определение `requiredText` — в `required-text.ts`. Все 3 прежних владельца (`companies.ts`, `contacts.ts`, `orders.ts`) очищены от локальных определений `requiredText` и импортируют функцию из `./required-text.js`. Функция не экспортируется в публичный вход пакета `apps/api/src/index.ts`. `compareAsc` (3 копии) и `appendFilter` (5 копий) сохранены в своих модулях и не затрагивались.
  - **К2:** `requiredText` занесён в реестр сторожа повторов `CONSOLIDATED_REGISTRY` в `tests/repeat-guard.ts` с каноническим домом `apps/api/src/required-text.ts` и областью (scope) `apps/api/src`. Добавлены проверки и мутационные тесты в `tests/guard-against-repeats.test.ts` и `apps/api/tests/one-required-text.test.ts` (проверено обнаружение несанкционированного дубликата в `apps/api/src` и изоляция области).
  - **К3:** Поведение: обычная строка проходит и возвращает нормализованную строку; пустая строка и строка из одних пробелов вызывают отказ `ValidationError` с `{ field, reason: 'invalid_length' }`; строка длиной ровно `maximum` проходит, длиннее `maximum` — отказ `ValidationError` с `{ field, reason: 'invalid_length' }`; не строка (null, undefined, number, boolean, object, array, symbol, function) — отказ `ValidationError` с `{ field, reason: 'required' }`. У каждого отказа проверены `field` и `reason`.
  - **К4:** Проверены публичные функции потребителей с поддельным клиентом транзакции базы данных:
    - `CompaniesService.create`: отклоняет пустые строки и строки из пробелов в `name` с `{ field: 'name', reason: 'invalid_length' }`, а также не-строки с `{ field: 'name', reason: 'required' }`.
    - `OrdersService.create`: отклоняет пустые строки и строки из пробелов в `order_number` с `{ field: 'order_number', reason: 'invalid_length' }`, а также не-строки с `{ field: 'order_number', reason: 'required' }`.
    - `ContactsService.create`: отклоняет пустые строки в `first_name` и `last_name` с `invalid_length`, а не-строки с `required`.
  - Актуализирован инвентарь `LIVE_MODULES` в `apps/api/tests/sort-orphans.test.ts` с добавлением `required-text.ts`.
- **Дисциплина ролей (PAIRED-TESTING.md) и окружение:**
  - Тестировщик изменял только файлы тестов (`tests/**`, `apps/api/tests/**`) и документацию полосы (`agents/pair3/**`). Файлы реализации `src/**` не читались и не изменялись.
  - Соблюдено правило 5: единая функция нормализации путей `toPosix` с приведением всех разделителей к `/`.
  - Соблюдено правило 6: проверки быстрые (выполнение нового тестового файла ~498 мс при общем бюджете 20 с).

