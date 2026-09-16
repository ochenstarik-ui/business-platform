# FND-CFG-24 — настройки предельных размеров и сроков запроса

Полоса: pair-2. Пакет: `packages/config`. Ветка: `pair2/request-limits`.

Предельный размер тела запроса сейчас зашит прямо в сервере: `apps/api/src/server.ts` объявляет `MAX_BODY_BYTES = 1_048_576` константой в коде. Настроить его нельзя, а он напрямую влияет на защиту от перегрузки. Задача выносит эти величины в пакет настроек. Сервер в этой задаче НЕ трогаем: переход на готовый читатель — отдельная задача.

## Что сделать

Новый файл `packages/config/src/request-limits.ts` и строка экспорта в `packages/config/src/index.ts`. Приёмы разбора берём из `packages/config/src/request-rate-limit.ts` — он написан этой же полосой и принят.

### Имена переменных окружения

- предельный размер тела запроса в байтах — `REQUEST_MAX_BODY_BYTES`
- предельный размер строки запроса в байтах — `REQUEST_MAX_URL_BYTES`
- предельное число заголовков — `REQUEST_MAX_HEADERS`
- срок ожидания чтения тела в миллисекундах — `REQUEST_BODY_TIMEOUT_MS`
- срок ожидания ответа обработчика в миллисекундах — `REQUEST_HANDLER_TIMEOUT_MS`

### Значения по умолчанию

Размер тела 1048576 — ровно то, что сейчас зашито в сервере, менять величину нельзя. Строка запроса 8192, число заголовков 100, срок чтения тела 10000, срок ответа обработчика 30000.

### Тип результата

Замороженный объект с полями `maxBodyBytes`, `maxUrlBytes`, `maxHeaders`, `bodyTimeoutMs`, `handlerTimeoutMs`; все значения — числа.

### Разбор и проверки

Функция `readRequestLimitsConfig` принимает объект окружения и возвращает `Result`.

Правила разбора те же, что в соседних файлах полосы: отсутствующее значение, `null`, пустая либо пробельная строка дают значение по умолчанию; не строка — ошибка; строгий разбор целого без знака минус и без дробной части; выход за границы — ошибка с полем, равным имени переменной, и причиной `invalid_value`.

Границы:

- размер тела: от 1024 до 104857600;
- размер строки запроса: от 256 до 65536;
- число заголовков: от 8 до 1000;
- срок чтения тела: от 100 до 600000;
- срок ответа обработчика: от 1000 до 600000.

Перекрёстное правило, проверяется после разбора всех значений: срок чтения тела не может превышать срок ответа обработчика — ошибка с полем `REQUEST_BODY_TIMEOUT_MS` и причиной `invalid_value`. Смысл простой: бессмысленно ждать тело дольше, чем отведено на весь ответ.

## Границы и правила

- Трогать только `packages/config/src/request-limits.ts` и строку экспорта в `index.ts`. Каталог `packages/config/tests/**` — зона тестировщика.
- `apps/api/**` не трогаем вообще, включая `server.ts`.
- Сравнение строк без `localeCompare`, возвращаемые объекты замораживать, никаких `any` и новых зависимостей.
- Перед отправкой прогонять `npx eslint .` по всему репозиторию, задачу проверять точечным прогоном своего файла тестов; полный `npm test` не запускать.

## Критерий приёмки

1. `npx tsc --noEmit -p packages/config`, `npx eslint .` и прогон своего файла тестов — чисто.
2. Каждая из этих мутаций обязана ронять прогон:
   - значение размера тела по умолчанию изменено: оно обязано совпадать с зашитым в сервере 1048576;
   - любое другое значение по умолчанию изменено;
   - любая из границ сдвинута на единицу;
   - перекрёстное правило про сроки снято;
   - проверка `null` как отсутствующего значения заменена на проверку только `undefined`.
3. Отдельно закрыты: равенство сроков чтения тела и ответа обработчика — это допустимо, ошибки быть не должно; значение `null` для каждой из пяти переменных.

## Отчёт кодера (agy2-codex)

- **Ветка:** `pair2/request-limits`
- **Что сделано в [`packages/config/src/request-limits.ts`](../../../packages/config/src/request-limits.ts) и [`packages/config/src/index.ts`](../../../packages/config/src/index.ts):**
  1. Экспортирована карта переменных окружения `REQUEST_LIMITS_ENV`:
     - `maxBodyBytes: 'REQUEST_MAX_BODY_BYTES'`
     - `maxUrlBytes: 'REQUEST_MAX_URL_BYTES'`
     - `maxHeaders: 'REQUEST_MAX_HEADERS'`
     - `bodyTimeoutMs: 'REQUEST_BODY_TIMEOUT_MS'`
     - `handlerTimeoutMs: 'REQUEST_HANDLER_TIMEOUT_MS'`
     - Объект заморожен через `Object.freeze()`.
  2. Экспортирован тип конфигурации `RequestLimitsConfig`:
     - `maxBodyBytes: number`
     - `maxUrlBytes: number`
     - `maxHeaders: number`
     - `bodyTimeoutMs: number`
     - `handlerTimeoutMs: number`
  3. Экспортированы константы значений по умолчанию и диапазонов:
     - Defaults: `DEFAULT_REQUEST_MAX_BODY_BYTES` (`1_048_576` — точно совпадает с зашитым в сервере), `DEFAULT_REQUEST_MAX_URL_BYTES` (`8192`), `DEFAULT_REQUEST_MAX_HEADERS` (`100`), `DEFAULT_REQUEST_BODY_TIMEOUT_MS` (`10000`), `DEFAULT_REQUEST_HANDLER_TIMEOUT_MS` (`30000`).
     - Экспортирован `DEFAULT_REQUEST_LIMITS_CONFIG` (заморожен через `Object.freeze()`).
     - Границы:
       - `maxBodyBytes`: [1024 .. 104857600] (`REQUEST_MAX_BODY_BYTES_MIN`, `REQUEST_MAX_BODY_BYTES_MAX`)
       - `maxUrlBytes`: [256 .. 65536] (`REQUEST_MAX_URL_BYTES_MIN`, `REQUEST_MAX_URL_BYTES_MAX`)
       - `maxHeaders`: [8 .. 1000] (`REQUEST_MAX_HEADERS_MIN`, `REQUEST_MAX_HEADERS_MAX`)
       - `bodyTimeoutMs`: [100 .. 600000] (`REQUEST_BODY_TIMEOUT_MS_MIN`, `REQUEST_BODY_TIMEOUT_MS_MAX`)
       - `handlerTimeoutMs`: [1000 .. 600000] (`REQUEST_HANDLER_TIMEOUT_MS_MIN`, `REQUEST_HANDLER_TIMEOUT_MS_MAX`)
  4. Реализована функция `readRequestLimitsConfig(env)`:
     - Функция чистая, глобальное окружение без передачи `env` не читается, разбор строго по аргументу `env`.
     - Разбор числовых параметров (`parseStrictInt`):
       - Отсутствующее значение (`undefined`), `null`, пустая либо пробельная строка дают значение по умолчанию.
       - Не строка — ошибка `{ field, reason: 'invalid_value' }`.
       - Строгий разбор целого без знака минус и без дробной части (`/^\+?\d+$/`), выход за границы диапазона или `!Number.isSafeInteger` — ошибка `{ field, reason: 'invalid_value' }`.
     - Строгий порядок валидации:
       1. Предельный размер тела `REQUEST_MAX_BODY_BYTES`.
       2. Предельный размер URL `REQUEST_MAX_URL_BYTES`.
       3. Предельное число заголовков `REQUEST_MAX_HEADERS`.
       4. Срок чтения тела `REQUEST_BODY_TIMEOUT_MS`.
       5. Срок ответа обработчика `REQUEST_HANDLER_TIMEOUT_MS`.
       6. Перекрёстное правило: срок чтения тела не может превышать срок ответа обработчика (`bodyTimeoutMs > handlerTimeoutMs`) — ошибка `{ field: 'REQUEST_BODY_TIMEOUT_MS', reason: 'invalid_value' }`. Равенство (`bodyTimeoutMs === handlerTimeoutMs`) допустимо.
     - Возвращаемый объект конфигурации заморожен через `Object.freeze()`.
  5. В [`packages/config/src/index.ts`](../../../packages/config/src/index.ts) добавлен экспорт `export * from './request-limits.js'`.
  6. Все заглушки «не реализовано» убраны, реализация полностью завершена.
  7. Дисциплина ролей соблюдена строго: файлы тестов (`tests/**`) кодером не трогались и не читались, работа велась исключительно в `packages/config/src/**`.
  8. Оркестрация: черновик реализации выполнен на Flash (high), аудит инвариантов и устойчивости к мутациям проведён моделью Gemini Pro (high).
- **Гейт (локальный прогон):**
  - `npx eslint .` — **ПРОЙДЕН** (0 ошибок по всему репозиторию).
  - `npx tsc --noEmit -p packages/config` — **ПРОЙДЕН** (0 ошибок).
  - Прогон файла тестов `npx vitest run packages/config/tests/request-limits.test.ts` — **ПРОЙДЕН** (143 теста, 0 падений).
- **Что спорно:**
  - Спорных моментов нет, все требования задания и критерии приёмки FND-CFG-24 выполнены в точности.

## Отчёт тестировщика (agy2-test)

- **Ветка:** `pair2/request-limits`
- **Что проверено:**
  1. **Экспорты и контракты (`packages/config/src/index.ts`, `packages/config/src/request-limits.ts`):**
     - Экспорт функции `readRequestLimitsConfig`.
     - Экспорт и структура карты `REQUEST_LIMITS_ENV` (`maxBodyBytes`, `maxUrlBytes`, `maxHeaders`, `bodyTimeoutMs`, `handlerTimeoutMs`), объект заморожен (`Object.isFrozen`).
     - Экспорт и значения констант по умолчанию (`DEFAULT_REQUEST_MAX_BODY_BYTES = 1048576`, `DEFAULT_REQUEST_MAX_URL_BYTES = 8192`, `DEFAULT_REQUEST_MAX_HEADERS = 100`, `DEFAULT_REQUEST_BODY_TIMEOUT_MS = 10000`, `DEFAULT_REQUEST_HANDLER_TIMEOUT_MS = 30000`) и объекта `DEFAULT_REQUEST_LIMITS_CONFIG` (заморожен).
     - Точное совпадение `DEFAULT_REQUEST_MAX_BODY_BYTES` (1048576) со значением константы `MAX_BODY_BYTES` в `apps/api/src/server.ts`.
     - Экспорт констант диапазонов: `REQUEST_MAX_BODY_BYTES_MIN` (1024), `REQUEST_MAX_BODY_BYTES_MAX` (104857600), `REQUEST_MAX_URL_BYTES_MIN` (256), `REQUEST_MAX_URL_BYTES_MAX` (65536), `REQUEST_MAX_HEADERS_MIN` (8), `REQUEST_MAX_HEADERS_MAX` (1000), `REQUEST_BODY_TIMEOUT_MS_MIN` (100), `REQUEST_BODY_TIMEOUT_MS_MAX` (600000), `REQUEST_HANDLER_TIMEOUT_MS_MIN` (1000), `REQUEST_HANDLER_TIMEOUT_MS_MAX` (600000).
  2. **Значения по умолчанию и тип результата:**
     - Вызов `readRequestLimitsConfig()` без аргументов, с `undefined` и с пустым объектом `{}` возвращает объект конфигурации со значениями по умолчанию.
     - Результирующий объект конфигурации заморожен (`Object.isFrozen`), все поля имеют числовой тип (`typeof === 'number'`).
  3. **Обработка отсутствующих, null, пустых и пробельных значений:**
     - Для каждой из 5 переменных окружения проверена изоляция при значении `null`, пустой строке `""` и строке из пробелов `"   "` — подставляется соответствующее дефолтное значение при валидности остальных параметров.
  4. **Строгая валидация типов и целых чисел:**
     - Передача нестроковых типов (`number`, `boolean`, `object`, `array`, `symbol`) вызывает ошибку `ValidationError` с соответствующим полем и причиной `invalid_value`.
     - Отклонение отрицательных чисел (`"-1"`, `"-100"`), дробных чисел (`"1024.5"`, `"100.0"`), научной нотации (`"1e6"`), шестнадцатеричных (`"0x20"`), строк с суффиксами (`"1024bytes"`), пробелов внутри, спецсимволов.
  5. **Точные границы диапазонов (проверка сдвига на ±1):**
     - `REQUEST_MAX_BODY_BYTES`: 1023 (отклонён), 1024 (принят), 104857600 (принят), 104857601 (отклонён).
     - `REQUEST_MAX_URL_BYTES`: 255 (отклонён), 256 (принят), 65536 (принят), 65537 (отклонён).
     - `REQUEST_MAX_HEADERS`: 7 (отклонён), 8 (принят), 1000 (принят), 1001 (отклонён).
     - `REQUEST_BODY_TIMEOUT_MS`: 99 (отклонён), 100 (принят), 600000 (принят при handlerTimeoutMs = 600000), 600001 (отклонён).
     - `REQUEST_HANDLER_TIMEOUT_MS`: 999 (отклонён), 1000 (принят при bodyTimeoutMs = 100), 600000 (принят), 600001 (отклонён).
  6. **Перекрёстное правило для сроков ожидания:**
     - `bodyTimeoutMs > handlerTimeoutMs` отклоняется с ошибкой `{ field: 'REQUEST_BODY_TIMEOUT_MS', reason: 'invalid_value' }`.
     - Равенство `bodyTimeoutMs === handlerTimeoutMs` разрешено и успешно проходит валидацию (протестировано на значениях 1000, 30000, 600000).
     - `bodyTimeoutMs < handlerTimeoutMs` успешно проходит валидацию.
  7. **Порядок валидации и приоритет ошибок:**
     - Индивидуальные проверки полей выполняются строго в порядке: `REQUEST_MAX_BODY_BYTES` -> `REQUEST_MAX_URL_BYTES` -> `REQUEST_MAX_HEADERS` -> `REQUEST_BODY_TIMEOUT_MS` -> `REQUEST_HANDLER_TIMEOUT_MS`.
     - Перекрёстное правило проверяется после валидации всех индивидуальных полей.
  8. **Критерии устойчивости к мутациям:**
     - Мутация любого значения по умолчанию ломает тесты.
     - Мутация значения по умолчанию `maxBodyBytes` (отличие от 1048576 в `apps/api/src/server.ts`) ломает тесты.
     - Сдвиг любой из 10 границ диапазонов на ±1 ломает тесты.
     - Отключение перекрёстного правила ломает тесты.
     - Замена проверки `null` на проверку только `undefined` ломает тесты.
  9. **Дисциплина ролей ([`PAIRED-TESTING.md`](../../../agents/PAIRED-TESTING.md)):**
     - Тесты разработаны строго в [`packages/config/tests/request-limits.test.ts`](../../../packages/config/tests/request-limits.test.ts) по тексту технического задания без изменения реализации `packages/config/src/**`.
- **Гейт (полный прогон на ветке `pair2/request-limits`):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок по всему репозиторию).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок, `tsc --build` успешен).
  - `npm test` — **ПРОЙДЕН** (204 файла тестов, 9791 тест успешно, 0 ошибок; 143/143 теста в `request-limits.test.ts` зелёные).
  - `npm run build` — **ПРОЙДЕН** (15 пакетов собраны успешно через Turborepo).
- **Спорные вопросы:**
  - Отсутствуют. Все требования спецификации FND-CFG-24 выполнены в точности, критерии приёмки соблюдены.
- Задача перенесена в `agents/pair2/done/`.

