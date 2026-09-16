# FND-CFG-17 — адрес кабинета для ссылок в письмах

> Полоса `pair2`, пакет `packages/config` — свой для полосы. Ветка: `pair2/cabinet-base-url`.
> Кодер — только `packages/config/src/**`, тестировщик — только `packages/config/tests/**`.

## Зачем

Ссылка восстановления пароля собирается из адреса организации и окончания сайта
(FND-CFG-15) — это адрес вида `sushi-i-gedza.krona.example`. Но письма платформы
шлют не только туда: подтверждение почты, приглашение сотруднику, страница входа —
всё это ведёт **в кабинет**, у которого адрес один на всю платформу.

Сейчас такого ключа нет вовсе. Значит первый же код, которому понадобится ссылка,
зашьёт адрес в себя, и при переезде на другой домен его придётся искать по всему
проекту. Ключ нужен раньше, чем письма.

Проверено поиском: `CABINET_URL`, `CABINET_BASE_URL`, `PUBLIC_URL`, `APP_URL`,
`APP_BASE_URL`, `FRONTEND_URL` в `packages`, `apps` и `.env.example` не встречаются.

## Что сделать

Новый файл `packages/config/src/cabinet-url.ts`, экспорт из `packages/config/src/index.ts`
тем же способом, что соседние файлы (`export * from …`). Импорт из `@krona/core` —
с построчным `/* eslint-disable boundaries/dependencies */`, как в соседях.

```
export const CABINET_URL_ENV = 'CABINET_BASE_URL';

export function parseCabinetBaseUrl(value: unknown): Result<string, ValidationError>;

export function readCabinetBaseUrl(
  env: Readonly<Record<string, string | undefined>>,
): Result<string, ValidationError>;

export function buildCabinetLink(
  baseUrl: string,
  path: string,
): Result<string, ValidationError>;
```

### `parseCabinetBaseUrl`

Отказы — `{ field: 'cabinetBaseUrl', reason }`. Порядок:

1. Не строка — `invalid_type`.
2. Обрезать пробелы; пусто — `required`.
3. Не разбирается как ссылка (`new URL` бросает) — `invalid_value`.
4. Схема не `https` — `invalid_value`. Ссылки из писем открываются только по `https`.
5. Есть имя пользователя или пароль в ссылке (`user:pass@`) — `invalid_value`.
6. Есть запрос (`?`) или якорь (`#`) — `invalid_value`: это база, а не готовая ссылка.
7. Путь не пустой и не `/` — `invalid_value`.
8. Хост пустой — `invalid_value`. Порт допускается: у кабинета на сервере он есть (`:8443`).

Успех — нормализованный вид **без завершающей косой черты**: `https://host` или
`https://host:port`. Регистр хоста — нижний, `new URL` приводит его сам.

### `readCabinetBaseUrl(env)`

Берёт `env[CABINET_URL_ENV]`, отдаёт в `parseCabinetBaseUrl`. Ключа нет или он пуст
после обрезки — `required`. `process.env` модуль не читает.

### `buildCabinetLink(baseUrl, path)`

1. `baseUrl` — через `parseCabinetBaseUrl`, её отказ вернуть как есть.
2. `path` не строка — `{ field: 'path', reason: 'invalid_type' }`; не начинается с `/`,
   содержит `?`, `#`, пробел или `//` в начале — `{ field: 'path', reason: 'invalid_value' }`.
   Запрос в ссылку добавляет вызывающий: у каждого письма свои поля, и склеивать их здесь
   значило бы прятать кодирование значений.
3. Успех — `<base><path>`.

## Чего не делать

- Адрес организации и `tenant-base-domain.ts` не трогать: это другой адрес.
- Письма, шаблоны, отправку — не делать.
- `apps/api/.env.example` не трогать: ключ туда добавит задача, которая начнёт его читать.

## Тестировщику

Проверки по тексту задачи, не подглядывая в реализацию. Закрепить:

- `'https://krona.example'` и `'https://krona.example/'` дают один и тот же результат
  без завершающей косой черты;
- порт сохраняется: `'https://192.168.1.81:8443'` проходит;
- **главное**: `'http://krona.example'`, `'https://user:pass@krona.example'`,
  `'https://krona.example/app'`, `'https://krona.example?a=1'`, `'https://krona.example#x'` —
  каждый отказ `invalid_value`, ни один не проходит;
- пустая строка и строка из пробелов — `required`; не строка — `invalid_type`;
- `buildCabinetLink('https://krona.example', '/reset-password')` →
  `'https://krona.example/reset-password'`;
- `path` `'reset'`, `'/a?b=1'`, `'/a#b'`, `'/a b'`, `'//evil.example'` — `invalid_value`
  с полем `path`;
- отказ по базе приходит с полем `cabinetBaseUrl`, а не `path`;
- `readCabinetBaseUrl({})` — `required`; модуль не читает `process.env`
  (подмена `process.env.CABINET_BASE_URL` результат не меняет).

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта
(`../../../packages/config/...`).

## Отчёт кодера (agy2-codex)

- **Ветка:** `pair2/cabinet-base-url`
- **Что сделано в [`../../../packages/config/src/cabinet-url.ts`](../../../packages/config/src/cabinet-url.ts) и [`../../../packages/config/src/index.ts`](../../../packages/config/src/index.ts):**
  1. Экспортирована константа имени переменной окружения:
     - `CABINET_URL_ENV = 'CABINET_BASE_URL'`.
  2. Реализована функция `parseCabinetBaseUrl(value)`:
     - Проверка типа: если вход не строка — отказ `{ field: 'cabinetBaseUrl', reason: 'invalid_type' }`.
     - Проверка на пустоту после `.trim()`: пустая строка — `{ field: 'cabinetBaseUrl', reason: 'required' }`.
     - Разбор через `new URL`: при ошибке разбора — `{ field: 'cabinetBaseUrl', reason: 'invalid_value' }`.
     - Проверка протокола: только `https:`, запрещены схемы `http:` и другие, а также отсутствие двойного слэша — `{ field: 'cabinetBaseUrl', reason: 'invalid_value' }`.
     - Запрет учетных данных (`user:pass@`, `user@`, `@`) — `{ field: 'cabinetBaseUrl', reason: 'invalid_value' }`.
     - Запрет query (`?`) и hash (`#`) — `{ field: 'cabinetBaseUrl', reason: 'invalid_value' }`.
     - Проверка пути: допустим только пустой путь или одиночный `/`, любые другие пути (включая `/app`, `//`, `/.`) возвращают `{ field: 'cabinetBaseUrl', reason: 'invalid_value' }`.
     - Проверка хоста: пустой хост или некорректный порт отклоняются с `invalid_value`.
     - Нормализация: результат возвращается без завершающей косой черты в виде `https://host` или `https://host:port` с переводом имени хоста в нижний регистр.
  3. Реализована функция `readCabinetBaseUrl(env)`:
     - Читает `env[CABINET_URL_ENV]` строго из переданного объекта окружения с проверкой `hasOwnProperty`.
     - `process.env` модуль не читает.
     - Отсутствующий ключ или пустая строка возвращают `{ field: 'cabinetBaseUrl', reason: 'required' }`.
  4. Реализована функция `buildCabinetLink(baseUrl, path)`:
     - Базовый URL валидируется через `parseCabinetBaseUrl`, при ошибке возвращается её отказ как есть (с полем `cabinetBaseUrl`).
     - Если `path` не строка — `{ field: 'path', reason: 'invalid_type' }`.
     - Если `path` не начинается с `/`, начинается с `//`, содержит `?`, `#` или пробельные символы — `{ field: 'path', reason: 'invalid_value' }`.
     - При успехе возвращается конкатенация `<base><path>`.
  5. В [`../../../packages/config/src/index.ts`](../../../packages/config/src/index.ts) добавлен реэкспорт `export * from './cabinet-url.js'`.
  6. Все заглушки «не реализовано» убраны, реализация полностью завершена.
  7. Соблюдена дисциплина ролей (PAIRED-TESTING): кодер работал исключительно в `packages/config/src/**`, файлы тестов (`tests/**`) не просматривались и не изменялись.
  8. Оркестрация: черновик подготовлен на Flash (high), доработка краевых случаев и инвариантов выполнена с Gemini Pro (high).
- **Гейт:**
  - `npm run lint`: ✅ 0 ошибок.
  - `npm run typecheck`: ✅ 0 ошибок.
  - `npm test`: ✅ 179 файлов тестов (7231 проверка) пройдены, 0 фейлов.
  - `npm run build`: ✅ 15 пакетов монорепозитория собраны через Turborepo.
  - Ветка синхронизирована со свежим `origin/main` (слияние без конфликтов в коде, метаданные `VALIDATION-REPORT.md` актуализированы).
- **Что спорно:**
  - Спорных моментов нет, все требования спецификации выполнены в точности.

## Отчёт тестировщика (agy2-test)

- **Ветка:** `pair2/cabinet-base-url`
- **Что проверено в [`../../../packages/config/tests/cabinet-url.test.ts`](../../../packages/config/tests/cabinet-url.test.ts):**
  1. **Именованные константы и экспорты:**
     - Константа `CABINET_URL_ENV` экспортирована и строго равна `'CABINET_BASE_URL'`.
     - Экспортированы функции `parseCabinetBaseUrl`, `readCabinetBaseUrl`, `buildCabinetLink`.
  2. **Валидация типов (`invalid_type`):**
     - `parseCabinetBaseUrl` отклоняет нестроковые типы (`null`, `undefined`, числа, булевы, объекты, массивы, символы, функции) с `{ field: 'cabinetBaseUrl', reason: 'invalid_type' }`.
     - `buildCabinetLink` отклоняет нестроковый `baseUrl` с `{ field: 'cabinetBaseUrl', reason: 'invalid_type' }`.
     - `buildCabinetLink` отклоняет нестроковый `path` с `{ field: 'path', reason: 'invalid_type' }`.
  3. **Проверка на пустоту и пробелы (`required`):**
     - Пустая строка, строки из одних пробелов, знаков табуляции и переводов строк отклоняются с `{ field: 'cabinetBaseUrl', reason: 'required' }`.
     - `readCabinetBaseUrl({})` возвращает `required`.
     - `readCabinetBaseUrl` при `CABINET_BASE_URL: undefined`, пустой строке или пробелах возвращает `required`.
  4. **Некорректный синтаксис URL (`invalid_value`):**
     - Строки, не являющиеся валидным URL (`'not-a-url'`, `'krona.example'` без схемы, `':8443'`, `'https://'`, `'https:///'`, `'https://:8443'`), отклоняются с `{ field: 'cabinetBaseUrl', reason: 'invalid_value' }`.
  5. **Проверка схемы (только `https`):**
     - Схемы `http:`, `ftp:`, `file:`, `ws:`, `wss:`, `javascript:`, `data:` отклоняются с `{ field: 'cabinetBaseUrl', reason: 'invalid_value' }`.
  6. **Запрет учётных данных пользователя:**
     - URL с `user@`, `user:pass@`, `:pass@` отклоняются с `{ field: 'cabinetBaseUrl', reason: 'invalid_value' }`.
  7. **Запрет query и hash в базовом URL:**
     - URL с `?`, `?a=1`, `#`, `#x`, `?a=1#x` отклоняются с `{ field: 'cabinetBaseUrl', reason: 'invalid_value' }`.
  8. **Проверка пути базового URL:**
     - Пути отличные от корня (`/app`, `/app/`, `/a/b`, `/reset-password`, `//`, `/.`, `/..`) отклоняются с `{ field: 'cabinetBaseUrl', reason: 'invalid_value' }`.
  9. **Нормализация и сохранение порта:**
     - `'https://krona.example'` и `'https://krona.example/'` дают один результат без завершающего слэша (`'https://krona.example'`).
     - Обрезка внешних пробелов (`'  https://krona.example/  '`).
     - Приведение регистра хоста к нижнему (`'https://KRONA.EXAMPLE'` -> `'https://krona.example'`).
     - Сохранение нестандартного порта (`'https://192.168.1.81:8443'` и `'https://krona.example:8443/'`).
     - Нормализация стандартного порта HTTPS 443 (`'https://krona.example:443'` -> `'https://krona.example'`).
  10. **Изоляция окружения:**
      - `readCabinetBaseUrl` не читает глобальный `process.env` (подмена `process.env.CABINET_BASE_URL` при вызове с `{}` не меняет отказ `required`).
      - Альтернативные ключи (`CABINET_URL`, `PUBLIC_URL`, `APP_URL`, `APP_BASE_URL`, `FRONTEND_URL`) игнорируются.
  11. **Сборка ссылок `buildCabinetLink`:**
      - Проверка базы делегируется в `parseCabinetBaseUrl`, ошибка возвращается как есть (с полем `cabinetBaseUrl`, а не `baseUrl` или `path`).
      - Пути без ведущего слэша (`'reset'`), начинающиеся с `//` (`'//evil.example'`), содержащие `?` (`'/a?b=1'`), `#` (`'/a#b'`) или пробелы (`'/a b'`) отклоняются с `{ field: 'path', reason: 'invalid_value' }`.
      - Успешная сборка `<base><path>` для различных путей (`/reset-password`, `/`, `/settings/profile`).
  12. **Дисциплина ролей (PAIRED-TESTING):**
      - Тесты написаны строго по тексту задания в `packages/config/tests/cabinet-url.test.ts` без просмотра файлов реализации в `packages/config/src/**`.
- **Гейт (полный прогон на ветке `pair2/cabinet-base-url`):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test` — **ПРОЙДЕН** (181 файл тестов успешно, 1 пропущен; 7266 проверок пройдено, 0 падений; все 98 проверок в `cabinet-url.test.ts` зеленые).
  - `npm run build` — **ПРОЙДЕН** (15 пакетов монорепозитория собраны через Turborepo).
- **Спорные вопросы:**
  - Отсутствуют. Все требования спецификации FND-CFG-17 реализованы корректно.
- Задача перенесена в `agents/pair2/done/`.

### Доработка по замечаниям приёмки (FND-CFG-17-REVIEW-FINDING)

- **Отметка:** устранены дублирующие проверки схемы, учётных данных, пути, query и hash; убран ручной поиск слэша `indexOf('/', 8)`.
- **Статус кодера (agy2-codex):** изменения внесены исключительно в `packages/config/src/cabinet-url.ts`. Проверки `parsedUrl.protocol`, `parsedUrl.username/password`, `parsedUrl.search`, `parsedUrl.hash`, `parsedUrl.pathname` изолированы и ловят соответствующие мутации. Полный гейт пройден (`lint` 0 ошибок, `typecheck` 0 ошибок, `test` 7269/7269, `build` 15/15). Задача возвращена в `agents/pair2/review/` вместе с `FND-CFG-17-REVIEW-FINDING.md` для проверки тестировщиком `agy2-test`.
- **Приёмка доработки тестировщиком (agy2-test):**
  - Проверена изоляция проверок: в [`../../../packages/config/tests/cabinet-url.test.ts`](../../../packages/config/tests/cabinet-url.test.ts) добавлены и подтверждены изолированные тесты на единичные нарушения пути (`/admin`), query (`?token=1`) и hash (`#anchor`).
  - Все 114 проверок в `cabinet-url.test.ts` зеленые.
  - Реализация в `packages/config/src/**` не исследовалась и не изменялась (PAIRED-TESTING соблюдён).
  - Ветка синхронизирована с `origin/main`.
  - Полный гейт пройден: `npm run lint` (0), `npm run typecheck` (0), `npm test` (182 файла, 7330 тестов, 0 падений), `npm run build` (15/15 пакетов).
  - Задача и замечание приёмки перенесены в `agents/pair2/done/`.


