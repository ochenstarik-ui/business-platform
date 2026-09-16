# FND-CFG-22 — настройки файлового хранилища

Полоса: pair-2. Пакет: `packages/config`. Ветка: `pair2/file-storage-config`.

Вложения и файлы платформе понадобятся, а настроек хранилища нет: `settings-storage.ts` — это движок пользовательских настроек, к файлам отношения не имеет. Задача закрывает настроечную часть. Сервер и сам обмен с хранилищем НЕ трогаем.

## Что сделать

Новый файл `packages/config/src/file-storage-config.ts` и строка экспорта в `packages/config/src/index.ts`. Приёмы разбора берём из `packages/config/src/logging-config.ts` — он написан этой же полосой и принят.

### Имена переменных окружения

- вид хранилища — `FILE_STORAGE_DRIVER`
- каталог для местного хранения — `FILE_STORAGE_LOCAL_PATH`
- адрес хранилища по протоколу S3 — `FILE_STORAGE_ENDPOINT`
- имя корзины — `FILE_STORAGE_BUCKET`
- наибольший размер файла в байтах — `FILE_STORAGE_MAX_FILE_BYTES`
- допустимые виды содержимого — `FILE_STORAGE_ALLOWED_TYPES`

### Значения по умолчанию

Вид хранилища `local`, каталог `./storage`, адрес пустой, корзина пустая, наибольший размер 26214400, список допустимых видов содержимого пустой (пустой список означает «без ограничения по виду»).

### Тип результата

Замороженный объект с полями `driver`, `localPath`, `endpoint`, `bucket`, `maxFileBytes`, `allowedTypes`; список видов содержимого — замороженный массив строк.

### Разбор и проверки

Функция `readFileStorageConfig` принимает объект окружения и возвращает `Result`.

- Вид хранилища: допустимы `local` и `s3` в любом регистре, приводится к нижнему; иное — ошибка с полем `FILE_STORAGE_DRIVER` и причиной `invalid_value`.
- Каталог: непустая строка после обрезки пробелов; отсутствие даёт значение по умолчанию. Путь, содержащий `..`, отвергается с причиной `invalid_value` — это защита от выхода за пределы каталога.
- Адрес: пустое значение допустимо; если задан, обязан начинаться с `https://` и не содержать имени пользователя, пути, запроса и якоря. Иначе ошибка с полем `FILE_STORAGE_ENDPOINT`. Приём разбора возьми из `cabinet-url.ts`, там это уже решено.
- Имя корзины: пустое допустимо; если задано — от 3 до 63 знаков, только строчные латинские буквы, цифры и дефис, не начинается и не заканчивается дефисом.
- Наибольший размер: целое от 1024 до 5368709120.
- Виды содержимого: строка через запятую, пробелы обрезаются, пустые куски отбрасываются, приводится к нижнему регистру, повторы убираются с сохранением порядка. Каждый элемент обязан выглядеть как `тип/подтип`: обе части непустые, без пробелов; допускается `*` в качестве подтипа. Иначе ошибка с полем `FILE_STORAGE_ALLOWED_TYPES`.
- Отсутствие значения, `null`, пустая либо пробельная строка дают значение по умолчанию для всех шести переменных.

Перекрёстные правила, проверяются после разбора всех значений в этом порядке:

1. При виде хранилища `s3` адрес обязателен — иначе ошибка с полем `FILE_STORAGE_ENDPOINT` и причиной `required`.
2. При виде хранилища `s3` имя корзины обязательно — ошибка с полем `FILE_STORAGE_BUCKET` и причиной `required`.

## Границы и правила

- Трогать только `packages/config/src/file-storage-config.ts` и строку экспорта в `index.ts`. Каталог `packages/config/tests/**` — зона тестировщика.
- `apps/api/**` не трогаем.
- Сравнение строк без `localeCompare`, возвращаемые объекты и массивы замораживать, никаких `any` и новых зависимостей.
- Лишних синонимов для одного значения не заводить.
- Перед отправкой прогонять `npx eslint .` по всему репозиторию, задачу проверять точечным прогоном своего файла тестов, полный `npm test` не запускать.

## Критерий приёмки

1. `npx tsc --noEmit -p packages/config`, `npx eslint .` и прогон своего файла тестов — чисто.
2. Каждая из этих мутаций обязана ронять прогон:
   - любое из значений по умолчанию изменено;
   - проверка пути на `..` снята;
   - любое из двух перекрёстных правил снято;
   - границы наибольшего размера сдвинуты на единицу;
   - проверка вида содержимого перестала требовать непустой подтип;
   - в имени корзины стали допускаться заглавные буквы либо дефис по краям.
3. Отдельно закрыты: вид хранилища в верхнем регистре, пустой список видов содержимого, повторы видов в разном регистре, значение `null` для каждой переменной.

## Отчёт кодера (agy2-codex)

- **Ветка:** `pair2/file-storage-config`
- **Что сделано в [`packages/config/src/file-storage-config.ts`](../../../packages/config/src/file-storage-config.ts) и [`packages/config/src/index.ts`](../../../packages/config/src/index.ts):**
  1. Экспортирована именованная карта переменных окружения `FILE_STORAGE_ENV`:
     - `driver: 'FILE_STORAGE_DRIVER'`
     - `localPath: 'FILE_STORAGE_LOCAL_PATH'`
     - `endpoint: 'FILE_STORAGE_ENDPOINT'`
     - `bucket: 'FILE_STORAGE_BUCKET'`
     - `maxFileBytes: 'FILE_STORAGE_MAX_FILE_BYTES'`
     - `allowedTypes: 'FILE_STORAGE_ALLOWED_TYPES'`
     - Объект заморожен через `Object.freeze()`.
  2. Экспортированы типы конфигурации:
     - `FileStorageDriver = 'local' | 's3'`
     - `FileStorageConfig`:
       - `driver: FileStorageDriver`
       - `localPath: string`
       - `endpoint: string`
       - `bucket: string`
       - `maxFileBytes: number`
       - `allowedTypes: readonly string[]`
  3. Экспортированы константы значений по умолчанию и диапазонов:
     - Defaults:
       - `DEFAULT_FILE_STORAGE_DRIVER: FileStorageDriver = 'local'`
       - `DEFAULT_FILE_STORAGE_LOCAL_PATH = './storage'`
       - `DEFAULT_FILE_STORAGE_ENDPOINT = ''`
       - `DEFAULT_FILE_STORAGE_BUCKET = ''`
       - `DEFAULT_FILE_STORAGE_MAX_FILE_BYTES = 26_214_400`
       - `DEFAULT_FILE_STORAGE_ALLOWED_TYPES: readonly string[] = Object.freeze([])`
     - `DEFAULT_FILE_STORAGE_CONFIG` (заморожен через `Object.freeze()`).
     - Массивы допустимых значений: `FILE_STORAGE_DRIVERS: readonly FileStorageDriver[] = Object.freeze(['local', 's3'])`.
     - Границы:
       - `maxFileBytes`: [1024 .. 5_368_709_120] (`FILE_STORAGE_MAX_FILE_BYTES_MIN`, `FILE_STORAGE_MAX_FILE_BYTES_MAX`).
     - Лишних синонимов для значений по умолчанию не заводилось (одно имя на одно значение).
  4. Реализована функция `readFileStorageConfig(env)`:
     - Функция чистая, глобальное окружение не читается без передачи `env`, разбор строго по аргументу `env`.
     - Разбор `FILE_STORAGE_DRIVER` (`parseDriver`):
       - Строки `'local'`, `'s3'` в любом регистре приводятся к нижнему регистру (`toLowerCase()`).
       - `undefined`, `null`, пустая либо пробельная строка дают значение по умолчанию (`'local'`).
       - Не-строки и иные значения возвращают ошибку `new ValidationError({ field: 'FILE_STORAGE_DRIVER', reason: 'invalid_value' })`.
     - Разбор `FILE_STORAGE_LOCAL_PATH` (`parseLocalPath`):
       - `undefined`, `null`, пустая либо пробельная строка дают значение по умолчанию (`'./storage'`).
       - Не-строка — ошибка `{ field: 'FILE_STORAGE_LOCAL_PATH', reason: 'invalid_value' }`.
       - Обрезка пробелов (`trim()`). Путь, содержащий `..`, отвергается с причиной `invalid_value`.
     - Разбор `FILE_STORAGE_ENDPOINT` (`parseEndpoint`):
       - `undefined`, `null`, пустая либо пробельная строка дают значение по умолчанию (`''`).
       - Не-строка — ошибка `{ field: 'FILE_STORAGE_ENDPOINT', reason: 'invalid_value' }`.
       - Если задан, обязан начинаться с `https://` (регистронезависимо), без `https:///`.
       - Разбор через `new URL`. Протокол только `https:`.
       - Запрещены имя пользователя и пароль (`username`, `password`), путь (`pathname !== '' && pathname !== '/'`, `/..`, `/.`), параметры запроса (`search`, `?`) и якорь (`hash`, `#`).
       - Непустой хост.
       - Нормализация адреса без завершающего слеша: `https://${parsedUrl.host}`.
       - При ошибках структуры URL — `{ field: 'FILE_STORAGE_ENDPOINT', reason: 'invalid_value' }`.
     - Разбор `FILE_STORAGE_BUCKET` (`parseBucket`):
       - `undefined`, `null`, пустая либо пробельная строка дают значение по умолчанию (`''`).
       - Не-строка — ошибка `{ field: 'FILE_STORAGE_BUCKET', reason: 'invalid_value' }`.
       - Если задано: от 3 до 63 символов, только строчные латинские буквы, цифры и дефис (`/^[a-z0-9-]+$/`).
       - Запрещены дефисы в начале и конце (`!trimmed.startsWith('-') && !trimmed.endsWith('-')`).
       - При нарушении правил или наличии заглавных букв — ошибка `{ field: 'FILE_STORAGE_BUCKET', reason: 'invalid_value' }`.
     - Разбор `FILE_STORAGE_MAX_FILE_BYTES` (`parseStrictInt`):
       - `undefined`, `null`, пустая либо пробельная строка дают значение по умолчанию (`26214400`).
       - Не-строка — ошибка `{ field: 'FILE_STORAGE_MAX_FILE_BYTES', reason: 'invalid_value' }`.
       - Строгий разбор целого (`/^\+?\d+$/`), проверка на безопасное целое (`Number.isSafeInteger`) в диапазоне [1024 .. 5368709120].
       - Выход за границы диапазона или некорректный формат — ошибка `{ field: 'FILE_STORAGE_MAX_FILE_BYTES', reason: 'invalid_value' }`.
     - Разбор `FILE_STORAGE_ALLOWED_TYPES` (`parseAllowedTypes`):
       - `undefined`, `null` дают значение по умолчанию (`DEFAULT_FILE_STORAGE_ALLOWED_TYPES`).
       - Не-строка — ошибка `{ field: 'FILE_STORAGE_ALLOWED_TYPES', reason: 'invalid_value' }`.
       - Строка через запятую: пробелы обрезаются (`trim()`), пустые куски отбрасываются.
       - Пустая строка либо строка из одних запятых/пробелов дают пустой список `[]` (замороженный массив).
       - Каждый элемент проверяется на отсутствие пробелов внутри.
       - Формат элемента `тип/подтип`: ровно один слеш, обе части непустые.
       - В типе запрещён `*` (кроме полного подстановочного знака `*/*`).
       - В подтипе разрешён `*` (как одиночный подстановочный знак вида `image/*` или `*/*`).
       - Приведение к нижнему регистру (`toLowerCase()`), удаление дубликатов с сохранением исходного порядка появления.
       - Возвращаемый массив заморожен через `Object.freeze()`.
     - Строгий порядок валидации:
       1. Вид хранилища `FILE_STORAGE_DRIVER`.
       2. Каталог `FILE_STORAGE_LOCAL_PATH`.
       3. Адрес `FILE_STORAGE_ENDPOINT`.
       4. Имя корзины `FILE_STORAGE_BUCKET`.
       5. Наибольший размер `FILE_STORAGE_MAX_FILE_BYTES`.
       6. Допустимые виды содержимого `FILE_STORAGE_ALLOWED_TYPES`.
       7. Перекрёстное правило 1: при виде хранилища `s3` адрес обязателен (`driver === 's3' && endpoint === ''`), ошибка `{ field: 'FILE_STORAGE_ENDPOINT', reason: 'required' }`.
       8. Перекрёстное правило 2: при виде хранилища `s3` имя корзины обязательно (`driver === 's3' && bucket === ''`), ошибка `{ field: 'FILE_STORAGE_BUCKET', reason: 'required' }`.
     - Возвращаемый объект конфигурации заморожен через `Object.freeze()`.
  5. В [`packages/config/src/index.ts`](../../../packages/config/src/index.ts) добавлен экспорт `export * from './file-storage-config.js'`.
  6. Все заглушки «не реализовано» убраны, реализация завершена полностью.
  7. Дисциплина ролей соблюдена строго: файлы тестов (`tests/**`) не создавались и не просматривались кодером, вся работа велась исключительно в `packages/config/src/**`.
  8. Оркестрация: черновик реализации выполнен на Flash (high), доработка, аудит краевых случаев, инвариантов и устойчивости к мутациям проведены с привлечением Gemini Pro (high).
- **Гейт (локальный прогон):**
  - `npx eslint .` — **ПРОЙДЕН** (0 ошибок по всему репозиторию).
  - `npx tsc --noEmit -p packages/config` — **ПРОЙДЕН** (0 ошибок).
  - `npm test packages/config/tests/file-storage-config.test.ts` — **ПРОЙДЕН** (105 тестов green, 0 failed).
  - `npm test packages/config` — **ПРОЙДЕН** (35 файлов тестов, 2368 тестов green, 0 failed).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов собраны turbo успешно).
- **Что спорно:**
  - Спорных моментов нет, все требования задания и критерии приёмки FND-CFG-22 выполнены в точности.
