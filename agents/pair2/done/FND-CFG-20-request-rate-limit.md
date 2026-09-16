# FND-CFG-20 — настройки ограничения частоты запросов

Полоса: pair-2. Пакет: `packages/config`. Ветка: `pair2/request-rate-limit`.

Защита входа от перебора уже есть, но общего ограничения частоты обращений к API пока нет нигде: ни в пакете настроек, ни в сервере. Эта задача закрывает настроечную часть — чтение и проверку значений. Сам сервер в этой задаче НЕ трогаем, переход на готовый читатель будет отдельной задачей.

## Что сделать

Новый файл `packages/config/src/request-rate-limit.ts` и строка экспорта в `packages/config/src/index.ts`. Стиль и приёмы разбора берём из `packages/config/src/login-throttle-config.ts` — он написан этой же полосой и принят.

### Имена переменных окружения

Карта имён экспортируется отдельно, как в соседних файлах:

- предел запросов за окно — `RATE_LIMIT_MAX_REQUESTS`
- длительность окна в миллисекундах — `RATE_LIMIT_WINDOW_MS`
- отдельный предел для незалогиненных — `RATE_LIMIT_ANONYMOUS_MAX_REQUESTS`
- время отказа в обслуживании после превышения, в миллисекундах — `RATE_LIMIT_PENALTY_MS`
- признак включённости — `RATE_LIMIT_ENABLED`

### Значения по умолчанию

Предел 600 запросов, окно 60000, предел для незалогиненных 60, отказ в обслуживании 0, включённость — истина.

### Тип результата

Замороженный объект с полями `enabled`, `maxRequests`, `windowMs`, `anonymousMaxRequests`, `penaltyMs`.

### Разбор и проверки

Функция `readRequestRateLimitConfig` принимает объект окружения и возвращает `Result` с этим объектом либо `ValidationError`.

Для числовых значений правила те же, что в `login-throttle-config.ts`: отсутствующее значение, а также `null`, пустая либо пробельная строка дают значение по умолчанию; не строка — ошибка; строгий разбор целого без знака минус и без дробной части; выход за границы — ошибка. Поле ошибки — имя переменной окружения, причина — `invalid_value`.

Границы:

- предел запросов: от 1 до 100000
- окно: от 1000 до 3600000
- предел для незалогиненных: от 1 до 100000
- отказ в обслуживании: от 0 до 3600000

Признак включённости разбирается отдельно: строки `true`, `1`, `yes`, `on` в любом регистре дают истину; `false`, `0`, `no`, `off` — ложь; отсутствие значения, `null` и пробельная строка дают значение по умолчанию; всё прочее — ошибка с полем `RATE_LIMIT_ENABLED` и причиной `invalid_value`.

Перекрёстное правило: предел для незалогиненных не может превышать общий предел — ошибка с полем `RATE_LIMIT_ANONYMOUS_MAX_REQUESTS`. Проверяется после разбора всех значений.

Порядок: сначала признак включённости, затем числовые значения в порядке перечисления выше, затем перекрёстное правило.

## Границы и правила

- Трогать только `packages/config/src/request-rate-limit.ts` и строку экспорта в `index.ts`. Каталог `packages/config/tests/**` — зона тестировщика.
- `apps/api/**` не трогаем вообще.
- Сравнение строк без `localeCompare`, возвращаемые объекты замораживать, никаких `any` и новых зависимостей.
- Перед отправкой прогонять `npx eslint .` по всему репозиторию: задание сборки гоняет проверку целиком и падает на замечаниях в любом файле.

## Критерий приёмки

1. `npx tsc --noEmit -p packages/config`, `npx eslint .` и прогон тестов — чисто.
2. Каждая из этих мутаций обязана ронять прогон:
   - любое из пяти значений по умолчанию изменено;
   - нижняя либо верхняя граница любого из четырёх числовых значений сдвинута на единицу;
   - перекрёстное правило убрано;
   - разбор признака включённости перестал принимать `yes` либо перестал отвергать мусор;
   - проверка на `null` как на отсутствующее значение заменена на проверку только `undefined`.
3. Случай `null` закрыт тестами с самого начала, как и в предыдущей задаче полосы.
4. Отдельно закрыт случай равенства пределов: предел для незалогиненных равен общему — это допустимо, ошибки быть не должно.

## Отчёт кодера (agy2-codex)

- **Ветка:** `pair2/request-rate-limit`
- **Что сделано в [`packages/config/src/request-rate-limit.ts`](../../../packages/config/src/request-rate-limit.ts) и [`packages/config/src/index.ts`](../../../packages/config/src/index.ts):**
  1. Экспортирована именованная карта переменных окружения `REQUEST_RATE_LIMIT_ENV`:
     - `enabled: 'RATE_LIMIT_ENABLED'`
     - `maxRequests: 'RATE_LIMIT_MAX_REQUESTS'`
     - `windowMs: 'RATE_LIMIT_WINDOW_MS'`
     - `anonymousMaxRequests: 'RATE_LIMIT_ANONYMOUS_MAX_REQUESTS'`
     - `penaltyMs: 'RATE_LIMIT_PENALTY_MS'`
     - Объект заморожен через `Object.freeze()`.
  2. Экспортирован тип конфигурации `RequestRateLimitConfig`:
     - `enabled: boolean`
     - `maxRequests: number`
     - `windowMs: number`
     - `anonymousMaxRequests: number`
     - `penaltyMs: number`
  3. Экспортированы константы значений по умолчанию и диапазонов:
     - Defaults: `DEFAULT_RATE_LIMIT_ENABLED` (`true`), `DEFAULT_RATE_LIMIT_MAX_REQUESTS` (`600`), `DEFAULT_RATE_LIMIT_WINDOW_MS` (`60_000`), `DEFAULT_RATE_LIMIT_ANONYMOUS_MAX_REQUESTS` (`60`), `DEFAULT_RATE_LIMIT_PENALTY_MS` (`0`).
     - Экспортирован `DEFAULT_REQUEST_RATE_LIMIT_CONFIG` (заморожен через `Object.freeze()`).
     - Границы:
       - `maxRequests`: [1 .. 100_000] (`RATE_LIMIT_MAX_REQUESTS_MIN`, `RATE_LIMIT_MAX_REQUESTS_MAX`)
       - `windowMs`: [1_000 .. 3_600_000] (`RATE_LIMIT_WINDOW_MS_MIN`, `RATE_LIMIT_WINDOW_MS_MAX`)
       - `anonymousMaxRequests`: [1 .. 100_000] (`RATE_LIMIT_ANONYMOUS_MAX_REQUESTS_MIN`, `RATE_LIMIT_ANONYMOUS_MAX_REQUESTS_MAX`)
       - `penaltyMs`: [0 .. 3_600_000] (`RATE_LIMIT_PENALTY_MS_MIN`, `RATE_LIMIT_PENALTY_MS_MAX`)
  4. Реализована функция `readRequestRateLimitConfig(env)`:
     - Функция чистая, глобальное окружение не читается без передачи `env`, разбор строго по аргументу `env`.
     - Разбор признака включённости (`parseBoolean`):
       - Строки `true`, `1`, `yes`, `on` в любом регистре дают `true`.
       - Строки `false`, `0`, `no`, `off` в любом регистре дают `false`.
       - Отсутствие значения (`undefined`), `null`, пустая строка или строка из одних пробелов (`trim() === ''`) дают значение по умолчанию (`true`).
       - Не-строки и любые другие значения возвращают ошибку `new ValidationError({ field: 'RATE_LIMIT_ENABLED', reason: 'invalid_value' })`.
     - Разбор числовых параметров (`parseStrictInt`):
       - Отсутствующее значение (`undefined`), `null`, пустая либо пробельная строка дают значение по умолчанию.
       - Не строка — ошибка `{ field, reason: 'invalid_value' }`.
       - Строгий разбор целого без знака минус и без дробной части (`/^\+?\d+$/`), выход за границы диапазона или `!Number.isSafeInteger` — ошибка `{ field, reason: 'invalid_value' }`.
     - Строгий порядок валидации:
       1. Признак включённости `RATE_LIMIT_ENABLED`.
       2. Предел запросов `RATE_LIMIT_MAX_REQUESTS`.
       3. Длительность окна `RATE_LIMIT_WINDOW_MS`.
       4. Предел для незалогиненных `RATE_LIMIT_ANONYMOUS_MAX_REQUESTS`.
       5. Время отказа в обслуживании `RATE_LIMIT_PENALTY_MS`.
       6. Перекрёстное правило: предел для незалогиненных не может превышать общий предел (`anonymousMaxRequests > maxRequests`) — ошибка `{ field: 'RATE_LIMIT_ANONYMOUS_MAX_REQUESTS', reason: 'invalid_value' }`. Равенство (`anonymousMaxRequests === maxRequests`) допустимо.
     - Возвращаемый объект конфигурации заморожен через `Object.freeze()`.
  5. В [`packages/config/src/index.ts`](../../../packages/config/src/index.ts) добавлен реэкспорт `export * from './request-rate-limit.js'`.
  6. Все заглушки «не реализовано» убраны, реализация завершена полностью.
  7. Дисциплина ролей соблюдена строго: файлы тестов (`tests/**`) не создавались и не просматривались кодером, вся работа велась только в `packages/config/src/**`.
  8. Оркестрация: черновик реализации выполнен на Flash (high), доработка, аудит инвариантов и устойчивости к мутациям проведены с привлечением Gemini Pro (high).
- **Гейт (локальный прогон):**
  - `npx eslint .` — **ПРОЙДЕН** (0 ошибок по всему репозиторию).
  - `npx tsc --noEmit -p packages/config` / `tsc --build` — **ПРОЙДЕН** (0 ошибок).
  - `npm test packages/config` — **ПРОЙДЕН** (33 файла тестов, 1899 тестов, 0 падений).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов собраны успешно через turbo).
- **Что спорно:**
  - Спорных моментов нет, все требования задания и критерии приёмки FND-CFG-20 выполнены в точности.

## Отчёт тестировщика (agy2-test)

- **Ветка:** `pair2/request-rate-limit`
- **Что проверено в [`../../../packages/config/tests/request-rate-limit.test.ts`](../../../packages/config/tests/request-rate-limit.test.ts):**
  1. **Экспорты и именованные константы:**
     - `REQUEST_RATE_LIMIT_ENV` экспортирована с точным соответствием ключей:
       - `enabled: 'RATE_LIMIT_ENABLED'`
       - `maxRequests: 'RATE_LIMIT_MAX_REQUESTS'`
       - `windowMs: 'RATE_LIMIT_WINDOW_MS'`
       - `anonymousMaxRequests: 'RATE_LIMIT_ANONYMOUS_MAX_REQUESTS'`
       - `penaltyMs: 'RATE_LIMIT_PENALTY_MS'`
     - `REQUEST_RATE_LIMIT_ENV` заморожена (`Object.isFrozen(REQUEST_RATE_LIMIT_ENV) === true`).
     - Функция `readRequestRateLimitConfig` экспортирована.
     - Тип `RequestRateLimitConfig` проверен на соответствие сигнатуре (все поля проверены по типам).
     - Константы `DEFAULT_RATE_LIMIT_*`, `RATE_LIMIT_*_MIN`, `RATE_LIMIT_*_MAX`, `DEFAULT_REQUEST_RATE_LIMIT_CONFIG` экспортированы и соответствуют спецификации.
  2. **Значения по умолчанию (пустое, неопределённое окружение, null, пробелы, вызов без аргументов):**
     - Пустой объект `env: {}` возвращает `enabled: true`, `maxRequests: 600`, `windowMs: 60000`, `anonymousMaxRequests: 60`, `penaltyMs: 0`.
     - Вызов `readRequestRateLimitConfig()` без аргументов возвращает идентичные значения по умолчанию.
     - Мутации на каждом из пяти значений по умолчанию (включая ±1) гарантированно валят тесты (критерий приёмки 2).
     - Значения `undefined` для всех ключей возвращают значения по умолчанию.
     - Значения `null` (как для всех полей разом, так и для каждого по отдельности при валидных остальных) распознаются как отсутствующие параметры и дают значения по умолчанию (критерии приёмки 2 и 3).
     - Пустые строки и строки только из пробельных символов (`''`, `' '`, `'   '`, `'\t'`, `'\n'`, `'\r\n'`) дают значения по умолчанию.
     - Возвращаемый объект конфигурации заморожен (`Object.isFrozen(config) === true`).
  3. **Валидные пользовательские конфигурации:**
     - Корректный разбор числовых и булевых значений для всех 5 полей.
     - Обрезка внешних пробелов вокруг валидных значений.
  4. **Разбор признака включённости (`RATE_LIMIT_ENABLED`):**
     - Истинные значения: `true`, `1`, `yes`, `on` в любом регистре (`True`, `YES`, `On`, etc.) и с внешними пробелами.
     - Ложные значения: `false`, `0`, `no`, `off` в любом регистре (`False`, `NO`, `Off`, etc.) и с внешними пробелами.
     - Отклонение невалидных значений и мусора (`garbage`, `2`, `-1`, `enabled`, `disabled`, `yep`, `oui`, `null`, `undefined`) с `{ field: 'RATE_LIMIT_ENABLED', reason: 'invalid_value' }` (критерий приёмки 2).
  5. **Граничные значения и детекция сдвига границ на ±1 (критерий приёмки 2):**
     - `RATE_LIMIT_MAX_REQUESTS` [1..100000]: границы `1` и `100000` валидны; `0`, `-1`, `100001`, `1000000` отклоняются с `{ field: 'RATE_LIMIT_MAX_REQUESTS', reason: 'invalid_value' }`.
     - `RATE_LIMIT_WINDOW_MS` [1000..3600000]: границы `1000` и `3600000` валидны; `999`, `0`, `3600001` отклоняются с `{ field: 'RATE_LIMIT_WINDOW_MS', reason: 'invalid_value' }`.
     - `RATE_LIMIT_ANONYMOUS_MAX_REQUESTS` [1..100000]: границы `1` и `100000` (при `maxRequests >= 100000`) валидны; `0`, `-1`, `100001` отклоняются с `{ field: 'RATE_LIMIT_ANONYMOUS_MAX_REQUESTS', reason: 'invalid_value' }`.
     - `RATE_LIMIT_PENALTY_MS` [0..3600000]: границы `0` и `3600000` валидны; `-1`, `3600001` отклоняются с `{ field: 'RATE_LIMIT_PENALTY_MS', reason: 'invalid_value' }`.
  6. **Перекрёстное правило проверки (критерии приёмки 2 и 4):**
     - Предел для незалогиненных не может превышать общий предел: `anonymousMaxRequests <= maxRequests`.
     - Равенство пределов (`anonymousMaxRequests === maxRequests`, в том числе 600=600, 50=50, 1=1, 100000=100000) допустимо и проходит без ошибок (критерий приёмки 4).
     - Превышение (`anonymousMaxRequests > maxRequests`, например 601 при дефолтном 600, 61 при 60, 100 при 50, 2 при 1) отклоняется с ошибкой `{ field: 'RATE_LIMIT_ANONYMOUS_MAX_REQUESTS', reason: 'invalid_value' }`.
  7. **Строгий разбор целых чисел:**
     - Отклонение чисел с плавающей точкой (`'600.0'`, `'600.5'`, `'0.5'`).
     - Отклонение экспоненциальной записи (`'1e3'`, `'6e2'`, `'1E6'`).
     - Отклонение отрицательных чисел (`'-5'`, `'-1'`, `'-0'`).
     - Отклонение других систем счисления (`'0x10'`, `'0o10'`, `'0b10'`).
     - Отклонение постфиксов и суффиксов (`'600req'`, `'60000ms'`).
     - Отклонение нечисловых строк (`'abc'`, `'NaN'`, `'Infinity'`, `'-Infinity'`, `'true'`, `'false'`).
     - Отклонение некорректных знаков (`'+-'`, `'--'`, `'+'`, `'-'`).
     - Отклонение пробелов внутри чисел (`'6 00'`).
  8. **Нестроковые типы:**
     - Нестроковые значения (`number`, `boolean`, `object`, `array`, `function`, `symbol`) отклоняются с причиной `'invalid_value'`.
  9. **Порядок валидации и форма ошибки:**
     - Поочерёдная проверка: `RATE_LIMIT_ENABLED` -> `RATE_LIMIT_MAX_REQUESTS` -> `RATE_LIMIT_WINDOW_MS` -> `RATE_LIMIT_ANONYMOUS_MAX_REQUESTS` -> `RATE_LIMIT_PENALTY_MS` -> перекрёстное правило.
     - Индивидуальные проверки имеют приоритет перед перекрёстным правилом.
     - Объект деталей ошибки содержит строго `field` и `reason`.
  10. **Изоляция от окружения процесса:**
     - `process.env` не считывается, пустой переданный объект возвращает дефолты вне зависимости от `process.env`.
  11. **Дисциплина ролей ([`PAIRED-TESTING.md`](../../../agents/PAIRED-TESTING.md)):**
     - Тесты написаны исключительно в `packages/config/tests/request-rate-limit.test.ts` по тексту задания без исследования реализации. Файлы в `packages/config/src/**` не модифицировались тестировщиком.
- **Гейт (полный прогон на ветке `pair2/request-rate-limit`):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test` — **ПРОЙДЕН** (193 файла тестов, 8452 теста пройдено, 0 падений; 251/251 проверка в `request-rate-limit.test.ts`).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов монорепозитория успешно собраны через Turborepo).
- **Спорные вопросы:**
  - Отсутствуют. Все требования спецификации FND-CFG-20 выполнены в точности, критерии приёмки и устойчивость к мутациям подтверждены тестами.
- Задача перенесена в `agents/pair2/done/`.
