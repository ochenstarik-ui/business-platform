# Пост-мерж аудит: 4eebe5c3 (agy-analitiks)

- **Диапазон аудита:** `a72dee05c751a14d58cec310e040b9a8910174bb..4eebe5c339c055eb8785c4118a80ce48ba7b8eea`
- **Короткий SHA:** `4eebe5c3`
- **Merge commits в диапазоне:**
  - `96c2b6f` Merge pull request 'feat(api): buildModuleEventRoutes (FND-API-7)' (#230) from pair3/module-events into main
  - `4eebe5c` Merge pull request 'feat(worker): parseDuration (WORKER-1)' (#231) from pair2/parse-duration into main
- **Затронутые файлы с кодом/контрактами/задачами:**
  - `apps/api/src/module-events.ts` (новый)
  - `apps/api/tests/module-events.test.ts` (новый)
  - `apps/worker/src/index.ts`
  - `apps/worker/src/parse-duration.ts` (новый)
  - `apps/worker/tests/parse-duration.test.ts` (новый)
  - `agents/pair2/done/WORKER-1-parse-duration.md`
  - `agents/pair3/done/FND-API-7-module-event-routes.md`
- **Аналитик:** `agy-analitiks` (независимая панель)
- **Дата:** 2026-09-13

---

## 1. Резюме

В данном диапазоне влиты две задачи фундамента и фоновых процессов:
1. **FND-API-7 (`apps/api`):** Функция `buildModuleEventRoutes` — построение детерминированной таблицы маршрутов событий между модулями (`EventRoute[]`) и выявление висячих слушателей (`danglingConsumed`) с жестким контролем инварианта пространства имён издателя (`eventsEmitted`).
2. **WORKER-1 (`apps/worker`):** Утилита `parseDuration` — разбор строковых конфигураций интервалов и таймаутов (`500ms`, `30s`, `5m`, `2h`, `1d`) в целочисленные миллисекунды (`number`) с защитой от переполнения (`Number.MAX_SAFE_INTEGER`).

В ходе независимого аудита выявлены:
- **WRK-1 (Medium):** Prototype Property Lookup Hazard в `parseDuration`: поиск множителя единицы через прямое обращение по ключу `UNIT_MULTIPLIERS[unitLower]` на обычном объекте приводит к тому, что единицы `'constructor'` и `'__proto__'` не распознаются как неизвестные (`undefined`), вызывают `TypeError` при умножении `bigint * Function`, который перехватывается внешним блоком `catch` и возвращает `{ field: 'duration', reason: 'invalid_duration' }` вместо требуемого спецификацией `{ field: 'duration', reason: 'invalid_unit' }`.
- **WRK-2 (Low):** Нарушение классификации ошибки при отсутствии единицы у нуля (`'0'`): проверка нулевого значения предшествует проверке наличия единицы измерения, из-за чего строка `'0'` (без единицы) возвращает `invalid_value`, в то время как `'100'` (также без единицы) возвращает `invalid_unit`. Аналогично `'0foo'` возвращает `invalid_value` вместо `invalid_unit`.
- **WRK-3 (Low):** Локальная ad-hoc проверка знаков `--`, `++`, `+-`, `-+`: захардкоженное условие `trimmed.includes(...)` добавлено под конкретные тесты тестера, что создает асимметрию обработки некорректного синтаксиса (`'10--s'` -> `invalid_duration`, но `'10-s'` -> `invalid_unit`, `'10*s'` -> `invalid_unit`).
- **WRK-4 (Info):** Допущение пробелов между числом и единицей (`'10   s'`) из-за квантификатора `\s*` в регулярном выражении, хотя спецификация требует формат `<целое><единица>`.
- **API-1 (Info):** Защитный `catch-all` в `buildModuleEventRoutes` проецирует любые исключения (например, бросающий getter в объекте модуля) на ошибку `{ field: 'modules', reason: 'invalid_type' }`.
- **ENV-1 (Info):** Права доступа на файл артефакта сборки `apps/worker/tsconfig.tsbuildinfo` (`EACCES` при `tsc --build` от другого пользователя), требующие обновления прав в окружении.

Реализация `buildModuleEventRoutes` выполнена качественно: инвариант изоляции пространства имён строго соблюден, структура детерминирована, мутации отсутствуют, результат глубоко заморожен (`Object.freeze`), сортировка независима от локали хоста.

---

## 2. Деньги и количества (Money & Precision)

### 2.1. Анализ `apps/worker/src/parse-duration.ts`
- Функция `parseDuration` предназначена для разбора временных конфигураций (таймауты джоб, интервалы расписаний). Денежные сущности здесь отсутствуют.
- Внутренние расчеты (множители единиц и валидация) ведутся строго на целочисленном типе `bigint`:
  ```ts
  const UNIT_MULTIPLIERS: Readonly<Record<string, bigint>> = Object.freeze({
    ms: 1n,
    s: 1_000n,
    m: 60_000n,
    h: 3_600_000n,
    d: 86_400_000n,
  });
  ```
- Обеспечен строгий контроль переполнения:
  ```ts
  if (totalMs > MAX_SAFE_INTEGER_BIGINT) {
    return err(new ValidationError({ field: 'duration', reason: 'overflow' }));
  }
  ```
- Финальное приведение `Number(totalMs)` выполняется только после гарантии, что результат укладывается в `[1..Number.MAX_SAFE_INTEGER]`.
- Запрет «никаких `number`/`parseFloat`/`toFixed` на денежном пути» не нарушен (величина не является денежной). `parseFloat`/`toFixed` в коде отсутствуют.

### 2.2. Анализ `apps/api/src/module-events.ts`
- Построение маршрутов событий модулей не затрагивает финансовые или числовые расчеты.
- `Number`, `parseFloat`, `toFixed` в коде полностью отсутствуют (проверено статическим поиском).

---

## 3. Надежность, валидация и контракты (Reliability, Validation & Contracts)

### WRK-1. Prototype Property Lookup Hazard в `parseDuration`

1. **Суть:** Объект `UNIT_MULTIPLIERS` инициализирован как стандартный литерал объекта `{ ... }`, прототипом которого является `Object.prototype`. Доступ к множителю осуществляется прямой индексацией:
   ```ts
   const unitLower = unitTrimmed.toLowerCase();
   const multiplier = UNIT_MULTIPLIERS[unitLower];
   if (multiplier === undefined) {
     return err(new ValidationError({ field: 'duration', reason: 'invalid_unit' }));
   }
   ```
   Если на вход подается строка длительности с неизвестной единицей измерения, совпадающей с именем свойства в прототипе (например, `'constructor'` или `'__proto__'`), выражение `UNIT_MULTIPLIERS[unitLower]` возвращает не `undefined`, а ссылку на функцию/объект из прототипа (`[Function: Object]` или `Object.prototype`).
   Проверка `if (multiplier === undefined)` успешно проходит. Далее выполняется операция:
   ```ts
   const totalMs = count * multiplier;
   ```
   В JavaScript умножение `BigInt` на `Function`/`Object` вызывает исключение `TypeError: Cannot mix BigInt and other types, use explicit conversions` (или `Cannot convert object to primitive value`). Это исключение перехватывается внешним блоком `catch` (строки 94–96) и возвращает:
   `err(new ValidationError({ field: 'duration', reason: 'invalid_duration' }))`.
   В результате нарушается требование спецификации WORKER-1: неизвестная единица должна возвращать ошибку с причиной `invalid_unit`, а не `invalid_duration`.

2. **Файл:строка:** `apps/worker/src/parse-duration.ts:3-9, 74-77, 87, 94-96`.

3. **Сценарий отказа:**
   ```ts
   import { parseDuration } from 'apps/worker/src/parse-duration.js';

   // Пользователь передал конфигурацию с неизвестной единицей 'constructor':
   const result = parseDuration('10constructor');

   // Ожидание по спецификации (Requirement 4: неизвестная единица):
   // { ok: false, error: ValidationError { field: 'duration', reason: 'invalid_unit' } }

   // Фактический результат:
   // { ok: false, error: ValidationError { field: 'duration', reason: 'invalid_duration' } }
   ```
   Причина: падение на шаге `10n * Object` с перехватом в общем `catch`.

4. **Уверенность:** подтверждено (проверено в Node.js v22).

5. **Severity:** Medium.

6. **Рекомендация:**
   Создать словарь множителей без прототипа либо использовать безопасную проверку `hasOwn`:
   ```ts
   const UNIT_MULTIPLIERS: Readonly<Record<string, bigint>> = Object.freeze(
     Object.assign(Object.create(null), {
       ms: 1n,
       s: 1_000n,
       m: 60_000n,
       h: 3_600_000n,
       d: 86_400_000n,
     })
   );
   ```
   или:
   ```ts
   if (!Object.prototype.hasOwnProperty.call(UNIT_MULTIPLIERS, unitLower)) {
     return err(new ValidationError({ field: 'duration', reason: 'invalid_unit' }));
   }
   ```

---

### WRK-2. Нарушение порядка проверки нуля и отсутствия единицы в `parseDuration`

1. **Суть:** В функции `parseDuration` проверка числового значения на ноль (строки 62–65) выполняется **до** проверки наличия и корректности единицы измерения (строки 68–71):
   ```ts
   // Zero check
   const digitsOnly = numStr.startsWith('+') ? numStr.slice(1) : numStr;
   if (/^0+$/.test(digitsOnly)) {
     return err(new ValidationError({ field: 'duration', reason: 'invalid_value' }));
   }

   // Unit checks
   const unitTrimmed = unitPart.trim();
   if (unitTrimmed === '') {
     return err(new ValidationError({ field: 'duration', reason: 'invalid_unit' }));
   }
   ```
   Если на вход передается строка `'100'` (без единицы), она доходит до строки 70 и возвращает `reason: 'invalid_unit'`.
   Если же передается строка `'0'` (также без единицы), срабатывает строка 64 и возвращает `reason: 'invalid_value'`.
   Аналогично, строка `'0foo'` (неизвестная единица `foo`) возвращает `invalid_value`, тогда как `'10foo'` возвращает `invalid_unit`.
   Спецификация в п.4 требует:
   > 4. Отсутствующая/неизвестная единица (`'100'`, `'5x'`) → `err(... reason:'invalid_unit')`.

2. **Файл:строка:** `apps/worker/src/parse-duration.ts:61-71`.

3. **Сценарий отказа:**
   ```ts
   // Строка без единицы для положительного числа:
   parseDuration('100'); // -> reason: 'invalid_unit'

   // Строка без единицы для нуля:
   parseDuration('0');   // -> reason: 'invalid_value' (рассинхронизация классификации ошибки)

   // Неизвестная единица для нуля:
   parseDuration('0xyz'); // -> reason: 'invalid_value' вместо 'invalid_unit'
   ```

4. **Уверенность:** подтверждено.

5. **Severity:** Low.

6. **Рекомендация:**
   Сначала валидировать наличие и допустимость единицы измерения (`unitTrimmed === ''` и проверка в `UNIT_MULTIPLIERS`), и только затем валидировать числовую часть на ноль/знак/дробность.

---

### WRK-3. Ad-hoc фильтрация сдвоенных знаков в `parseDuration`

1. **Суть:** В строках 38–41 добавлена точечная проверка:
   ```ts
   // Malformed syntax: consecutive signs anywhere in the string
   if (trimmed.includes('--') || trimmed.includes('++') || trimmed.includes('+-') || trimmed.includes('-+')) {
     return err(new ValidationError({ field: 'duration', reason: 'invalid_duration' }));
   }
   ```
   Эта проверка была добавлена в ответ на конкретные тесты тестера (`'--10s'`, `'++5m'`, `'10--s'`).
   Однако для любых других некорректных знаков между числом и единицей (например, `'10-s'`, `'10+s'`, `'10*s'`, `'10#s'`):
   - Строка не содержит сдвоенных знаков.
   - Регулярное выражение `^([+-]?(?:\d+...))\s*(.*)$` выделяет `'10'` как число и `'-s'` (или `'+s'`, `'*s'`) как единицу.
   - Функция возвращает `reason: 'invalid_unit'`, а не `invalid_duration`.
   Возникает непоследовательное поведение: `'10--s'` классифицируется как `invalid_duration`, а `'10-s'` — как `invalid_unit`.

2. **Файл:строка:** `apps/worker/src/parse-duration.ts:38-41, 43-46`.

3. **Сценарий отказа:**
   ```ts
   parseDuration('10--s'); // -> { field: 'duration', reason: 'invalid_duration' }
   parseDuration('10-s');  // -> { field: 'duration', reason: 'invalid_unit' }
   ```

4. **Уверенность:** подтверждено.

5. **Severity:** Low.

6. **Рекомендация:**
   Использовать строгое регулярное выражение целостного формата длительности без эвристического поиска подстрок:
   `/^[+-]?\d+(?:\.\d+)?\s*[a-zA-Z]+$/` с последующим разбором компонентов.

---

### WRK-4. Допущение пробелов между числом и единицей в `parseDuration`

1. **Суть:** Регулярное выражение разбора строки использует `\s*` между числовой частью и единицей измерения:
   ```ts
   const match = trimmed.match(/^([+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)(?:[eE][+-]?\d+)?)\s*(.*)$/);
   ```
   Требование 1 формулирует формат строго как `<целое><единица>` (`'500ms'`, `'30s'`), а требование 2 регламентирует «обрезку пробелов (`'  10s '`)» (внешних).
   В текущей реализации строки вида `'10    s'`, `'5\t\tm'`, `'2\nh'` парсятся как успешные (`ok(10000)` и т.д.).
2. **Файл:строка:** `apps/worker/src/parse-duration.ts:43`.
3. **Сценарий отказа:** Нестрогая валидация входной конфигурации допускает нетипичный синтаксис с внутренними переносами строк и табуляциями.
4. **Уверенность:** подтверждено.
5. **Severity:** Info.
6. **Рекомендация:** Если внутренние пробелы между числом и суффиксом не допускаются контрактом, заменить `\s*` на отсутствие разделителя (непосредственное следование единицы за числом).

---

### API-1. Проекция непредвиденных исключений на `modules: invalid_type` в `buildModuleEventRoutes`

1. **Суть:** Вся функция `buildModuleEventRoutes` обернута в блок `try/catch`:
   ```ts
   } catch {
     return err(new ValidationError({ field: 'modules', reason: 'invalid_type' }));
   }
   ```
   Если на вход подан массив, но один из его элементов содержит выбрасывающий getter (например, `get moduleId() { throw new Error('getter bomb'); }`), ошибка возвращается с указанием `{ field: 'modules', reason: 'invalid_type' }`.
   Это обеспечивает требование «никогда не бросать `throw`», однако семантически сообщает о неверном типе всего массива `modules`, когда сам массив валиден.
2. **Файл:строка:** `apps/api/src/module-events.ts:189-191`.
3. **Сценарий отказа:** Враждебный или проксированный объект в массиве модулей приводит к диагностике неверного типа массива модулей.
4. **Уверенность:** подтверждено.
5. **Severity:** Info.

---

## 4. Изоляция арендаторов, пространств имён, RLS, SQL и безопасность (Security)

### 4.1. Инвариант пространства имён событий (ИНВАРИАНТ БЕЗОПАСНОСТИ в FND-API-7)
Проверена реализация изоляции пространств имён в `apps/api/src/module-events.ts`:
- **Выделение короткого имени модуля:**
  ```ts
  const lastDotIndex = rawModuleId.lastIndexOf('.');
  const shortName = rawModuleId.slice(lastDotIndex + 1);
  ```
  Для любого reverse-DNS идентификатора (`ru.krona.staff`, `ru.krona.crm.billing`) корректно извлекается последний сегмент (`staff`, `billing`).
- **Контроль публикации (`eventsEmitted`):**
  ```ts
  const firstDotIndex = rawEvent.indexOf('.');
  const eventFirstSegment = rawEvent.slice(0, firstDotIndex);
  if (eventFirstSegment !== shortName) {
    return err(new ValidationError({ field: 'eventsEmitted', reason: 'event_out_of_namespace' }));
  }
  ```
  Модуль лишен возможности объявить событие за пределами своего домена (например, `ru.krona.staff` не может объявить `finance.invoice.paid`).
- **Свобода потребления (`eventsConsumed`):**
  Ограничение не накладывается на слушателей, что позволяет модулям подписываться на любые события экосистемы.
- **Единственность издателя:**
  ```ts
  if (eventEmitterMap.has(rawEvent)) {
    return err(new ValidationError({ field: 'eventsEmitted', reason: 'duplicate_emitter' }));
  }
  eventEmitterMap.set(rawEvent, rawModuleId);
  ```
  Полностью исключена возможность перехвата или повторного объявления одного и того же события двумя разными модулями.

### 4.2. Изоляция арендаторов, RLS и SQL
- Ни один из измененных компонентов (`module-events.ts`, `parse-duration.ts`) не обращается к БД, пулам соединений или сессиям арендаторов.
- SQL-запросы в диффе отсутствуют.
- Секреты или токены в кодовой базе не зафиксированы. Тестовые токены в тестах являются синтетическими маркерами проверки отсутствия отражения ввода (`SUPER_SECRET_RAW_TOKEN_XYZ`, `5SECRET_LEAK_TOKEN_x`).

### 4.3. Отражение непроверенного ввода
- Все ошибки `ValidationError` во всех ветках обоих компонентов оперируют исключительно константными строковыми литералами `{ field: '...', reason: '...' }`.
- Непроверенный ввод пользователя/модуля ни при каких условиях не интерполируется в тело ошибки, сообщение или детали валидации.

---

## 5. Локализация и системное окружение (i18n & Host Environment)

### Проверено, чисто:
- **Отсутствие UI-строк:** Новые компоненты не содержат пользовательских строк интерфейса. Все ошибки представляют собой машинные коды протокола (`invalid_id`, `invalid_event`, `event_out_of_namespace`, `invalid_unit`, `overflow` и др.).
- **Независимость от локали хоста:**
  - В `apps/api/src/module-events.ts` сортировка `routes` по `event`, `consumedBy` по `moduleId`, и `danglingConsumed` реализована строго через ASCII-сравнение `<` и `>` (функция `compareAsc`). Метод `String.prototype.localeCompare` не используется:
    ```ts
    function compareAsc(a: string, b: string): number {
      if (a < b) return -1;
      if (a > b) return 1;
      return 0;
    }
    ```
    Это обеспечивает 100% повторяемость сортировки маршрутов независимо от системных настроек `LC_ALL`, `LANG` или окружения Node.js.
  - В `apps/worker/src/parse-duration.ts` операции основаны на чисто математическом скейлинге в `bigint` без обращения к объектам `Date`, `Intl` или часовым поясам `process.env.TZ`.

---

## 6. Регрессии и тесты (Testing & Vacuum Tests)

### 6.1. Тестовое покрытие
- **`apps/api/tests/module-events.test.ts`:** 926 строк, 35 детализированных тестов. Полностью покрыты все 12 требований спецификации FND-API-7, включая глубокую проверку инварианта изоляции пространств имён, глубокое замораживание (`Object.isFrozen`), порядок сортировки, нечувствительность к порядку входных данных и прототипную безопасность (`Object.create(null)`).
- **`apps/worker/tests/parse-duration.test.ts`:** 365 строк, 28 тестов. Проверены все размерности времени (`ms`, `s`, `m`, `h`, `d`), регистронезависимость, обрезка пробелов, граничные значения до `Number.MAX_SAFE_INTEGER` и отсечение переполнения.
- **Общий прогон:** все 121 тестовый файл кодовой базы (3185 тестов) проходят успешно.

### 6.2. Контроль вакуумных тестов
- В измененных файлах тестов полностью отсутствуют `it.skip`, `describe.skip`, `it.todo`, `it.fails`, `test.skip`.
- В тестах отсутствуют пустые блоки `try/catch` или подавление ошибок. Вспомогательные функции `expectOk` и `expectError` гарантируют падение теста при отклонении результата от ожидаемого `Result`.

### 6.3. ENV-1 (Info): Права доступа к артефактам сборки
- При запуске полной сборки `tsc --build` выявлена ошибка записи артефакта инкрементальной сборки:
  `error TS5033: Could not write file '.../apps/worker/tsconfig.tsbuildinfo': EACCES: permission denied`.
  Файл был создан учетной записью предыдущего агента (`agy3-codex`).
  Проверка компиляции через `npx tsc --noEmit` и линтинг через `eslint .` проходят с кодом возврата 0 без единой ошибки и предупреждения.

---

## 7. Сводная таблица находок

| ID | Область | Суть находки | Файл:строка | Severity | Уверенность |
|---|---|---|---|---|---|
| **WRK-1** | Надежность / Прототип | Prototype Lookup Hazard: единицы `'constructor'` и `'__proto__'` вызывают `TypeError` и возвращают `invalid_duration` вместо `invalid_unit` | `apps/worker/src/parse-duration.ts:74, 87, 94` | **Medium** | Подтверждено |
| **WRK-2** | Контракт / Валидация | Нарушение классификации ошибки: строка `'0'` (без единицы) возвращает `invalid_value`, а не `invalid_unit` | `apps/worker/src/parse-duration.ts:63, 70` | **Low** | Подтверждено |
| **WRK-3** | Надежность / Синтаксис | Ad-hoc фильтрация сдвоенных знаков приводит к асимметрии обработки некорректного синтаксиса (`'10--s'` vs `'10-s'`) | `apps/worker/src/parse-duration.ts:39, 43` | **Low** | Подтверждено |
| **WRK-4** | Контракт / Синтаксис | Допущение пробелов между числом и единицей (`'10   s'`) при спецификации формата `<целое><единица>` | `apps/worker/src/parse-duration.ts:43` | **Info** | Подтверждено |
| **API-1** | Надежность / Обработка | Защитный `catch-all` возвращает `{ field: 'modules', reason: 'invalid_type' }` при любых исключениях внутри функции | `apps/api/src/module-events.ts:189-191` | **Info** | Подтверждено |
| **ENV-1** | Окружение / Сборка | `EACCES` при записи `apps/worker/tsconfig.tsbuildinfo` из-за прав учетной записи `agy3-codex` | `apps/worker/tsconfig.tsbuildinfo` | **Info** | Подтверждено |
