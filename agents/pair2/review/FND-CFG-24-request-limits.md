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
