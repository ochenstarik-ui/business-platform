# FND-CFG-11 — ключ адреса сайта платформы и разбор адреса организации

> Полоса `pair2`, пакет `packages/config` — свой для полосы.
> Ветка: `pair2/tenant-base-domain`.
> Кодер — только `packages/config/src/**`, тестировщик — только `packages/config/tests/**`.

## Зачем

Адрес организации устроен как в ВК: имя организации плюс окончание сайта платформы —
`sushi-i-gedza.<сайт платформы>`. Владелец решил 2026-09-15: **сайта у платформы пока нет,
окончание должно лежать в ключе конфигурации, чтобы сайт можно было поменять**.

Отсюда простое правило, на котором держится всё остальное: **в базе хранится только имя
организации** (`sushi-i-gedza`), без окончания. Окончание приклеивается при построении
адреса и отрезается при разборе входящего запроса — в одном месте, из одного ключа.

Проверено поиском: ключей базового адреса (`BASE_DOMAIN`, `BASE_URL`, `PUBLIC_URL`,
`APP_DOMAIN` и подобных) в `packages`, `apps` и `.env.example` нет.

## Что сделать

Новый файл `packages/config/src/tenant-base-domain.ts`, экспорт из `packages/config/src/index.ts`
тем же способом, что `database-url.ts` (`export * from …`).

Импорт из `@krona/core` в этом пакете требует построчного
`/* eslint-disable boundaries/dependencies */` в начале файла — так уже сделано
в `database-url.ts`. Это известный технический долг, повторить как есть.

```
export const TENANT_BASE_DOMAIN_ENV = 'TENANT_BASE_DOMAIN';
export const TENANT_BASE_DOMAIN_MAX_LENGTH = 189;

export function parseTenantBaseDomain(value: unknown): Result<string, ValidationError>;
export function readTenantBaseDomain(
  env: Readonly<Record<string, string | undefined>>,
): Result<string, ValidationError>;
export function buildTenantHost(label: string, baseDomain: string): Result<string, ValidationError>;
export function parseTenantHost(host: unknown, baseDomain: string): Result<string, ValidationError>;
```

### `parseTenantBaseDomain` — окончание сайта

Отказы — `{ field: 'baseDomain', reason }`. Порядок:

1. Не строка — `invalid_type`.
2. Обрезать пробелы по краям; пустая строка — `required`.
3. Нижний регистр **без локали** (`toLowerCase()`).
4. Есть `://`, `/`, `:`, `@`, `?` или `#` — `invalid_value`: ключ — это имя сайта,
   а не ссылка. `https://krona.example` и `krona.example:443` отклоняются.
5. Длиннее `TENANT_BASE_DOMAIN_MAX_LENGTH` — `too_long`. 189 — это предел полного имени (253)
   за вычетом места под самое длинное имя организации (63) и точку.
6. Точка в конце, точка в начале или две точки подряд — `invalid_value`.
7. Меньше двух частей через точку — `invalid_value`: `localhost` не годится, `krona.example` годится.
8. Каждая часть: 1–63 знака, только `a-z`, `0-9` и дефис, без дефиса по краям — иначе `invalid_value`.
   **Служебные метки `xn--` здесь разрешены** — в отличие от имени организации: сайт
   платформы наш, и если когда-нибудь он будет на кириллице, в конфигурацию он запишется
   латинской записью `xn--…`.

### `readTenantBaseDomain(env)`

Берёт `env[TENANT_BASE_DOMAIN_ENV]` и отдаёт в `parseTenantBaseDomain`. Ключа нет — тот же
отказ `required`. Сам `process.env` не читает: окружение передаётся параметром.

### `buildTenantHost(label, baseDomain)`

Имя организации проверяется `normalizeTenantDomain` из `@krona/core`, окончание —
`parseTenantBaseDomain`. Отказ любой из них возвращается как есть. Успех —
`<имя>.<окончание>`: `buildTenantHost('Sushi-I-Gedza', 'krona.example')` →
`'sushi-i-gedza.krona.example'`.

### `parseTenantHost(host, baseDomain)` — адрес входящего запроса → имя организации

Отказы — `{ field: 'host', reason }`. Порядок:

1. Окончание проверить `parseTenantBaseDomain`; его отказ вернуть как есть.
2. `host` не строка — `invalid_type`.
3. Обрезать, нижний регистр без локали, отрезать порт (`:8443`), если он есть.
4. Адрес совпадает с самим окончанием — `no_tenant`: это главная страница сайта, а не организация.
5. Адрес не заканчивается на `.<окончание>` — `foreign_host`. Сравнение по целой части:
   `evilkrona.example` при окончании `krona.example` — это `foreign_host`, а не организация `evil`.
6. Перед окончанием осталось больше одной части (`a.b.krona.example`) — `invalid_value`.
7. Оставшееся имя отдать в `normalizeTenantDomain`; её отказ вернуть как есть, успех — имя.

## Чего не делать

- `process.env` внутри модуля не читать.
- Сертификаты, DNS, Caddy и маршрутизацию по адресу не трогать — это следующие задачи.
- `apps/api/.env.example` не трогать — это другой пакет; ключ туда добавит задача входа.

## Тестировщику

Проверки по тексту задачи, не подглядывая в реализацию. Закрепить:

- **главная защита**: `parseTenantHost('evilkrona.example', 'krona.example')` — `foreign_host`,
  а не успех;
- `parseTenantHost('Sushi-I-Gedza.Krona.Example:8443', 'krona.example')` → `'sushi-i-gedza'`;
- главная страница: `parseTenantHost('krona.example', 'krona.example')` — `no_tenant`;
- вложенный адрес `a.b.krona.example` — `invalid_value`;
- имя организации с запрещённым знаком приходит отказом **из ядра**: `x_y.krona.example`
  даёт `reason` от `normalizeTenantDomain`;
- окончание: `https://krona.example`, `krona.example:443`, `krona.example.`, `.krona.example`,
  `krona..example`, `localhost` — отклоняются; `xn--80ak6aa92e.xn--p1ai` проходит;
- граница длины окончания: 189 знаков проходит, 190 — `too_long`;
- `readTenantBaseDomain({})` — `required`; модуль не читает `process.env` — проверка
  подменяет `process.env.TENANT_BASE_DOMAIN` и убеждается, что результат от этого не меняется;
- `buildTenantHost` приклеивает окончание к нормализованному имени и отклоняет
  зарезервированное имя отказом из ядра.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта
(`../../../packages/config/...`).

## Отчёт кодера (agy2-codex)

- **Ветка:** `pair2/tenant-base-domain`
- **Что сделано:**
  1. **Поверхность (первый коммит `560bdf1`):**
     - В [`../../../packages/config/src/tenant-base-domain.ts`](../../../packages/config/src/tenant-base-domain.ts) объявлены константы `TENANT_BASE_DOMAIN_ENV`, `TENANT_BASE_DOMAIN_MAX_LENGTH` и экспортированы сигнатуры функций `parseTenantBaseDomain`, `readTenantBaseDomain`, `buildTenantHost`, `parseTenantHost`.
     - Добавлен экспорт `export * from './tenant-base-domain.js';` в [`../../../packages/config/src/index.ts`](../../../packages/config/src/index.ts).
     - Ветка `pair2/tenant-base-domain` опубликована в origin как сигнал тестировщику.
  2. **Реализация (оркестрация Flash + Gemini Pro, коммит `122f2ac`):**
     - Черновик реализации подготовлен моделью Flash (high), последующий глубокий аудит краевых случаев, чистоты инвариантов и устойчивости к мутациям проведён моделью Gemini Pro (high).
     - В [`../../../packages/config/src/tenant-base-domain.ts`](../../../packages/config/src/tenant-base-domain.ts) реализована вся функциональность строго по спецификации FND-CFG-11:
       - `parseTenantBaseDomain`: порядок проверок (не строка -> `invalid_type`; пустая строка после trim -> `required`; `toLowerCase()` без локали; запрет `://`, `/`, `:`, `@`, `?`, `#` -> `invalid_value`; длина > 189 -> `too_long`; точка в начале/конце или двойная точка -> `invalid_value`; меньше 2 частей -> `invalid_value`; длина метки 1-63, допустимые символы `a-z0-9-`, без дефиса по краям -> `invalid_value`; метки `xn--` разрешены).
       - `readTenantBaseDomain`: чтение из переданного `env[TENANT_BASE_DOMAIN_ENV]`, отсутствие ключа или `undefined` даёт `required`. `process.env` напрямую не читается.
       - `buildTenantHost`: проверка имени через `normalizeTenantDomain`, окончания через `parseTenantBaseDomain`, возврат ошибок как есть, при успехе `${name}.${baseDomain}`.
       - `parseTenantHost`: валидация `baseDomain` через `parseTenantBaseDomain` (ошибка как есть); проверка типа `host` (`invalid_type`); trim, `toLowerCase()`, отсечение порта `:\d+` (включая скобки для IPv6-литералов); совпадение с окончанием -> `no_tenant`; отсутствие суффикса `.<baseDomain>` -> `foreign_host` (включая защиту от склейки имён типа `evilkrona.example`); больше одной части перед суффиксом -> `invalid_value`; оставшееся имя передаётся в `normalizeTenantDomain` ядра, результат возвращается напрямую.
  3. **Локальный гейт:**
     - `npm run lint` — зелёный (0 ошибок).
     - `npm run typecheck` — зелёный (0 ошибок).
     - `npm run build` — зелёный (все 15 пакетов turborepo собраны успешно).
     - `npm test packages/config` — зелёный (26 тестовых файлов, 989 тестов, в том числе 103/103 в `tenant-base-domain.test.ts`).
     - `main` синхронизирован и влит в ветку.
  4. **Соблюдение границ ролей:**
     - Изменения производились строго в `packages/config/src/**`.
     - Файлы тестов не читались и не редактировались кодером.
- **Спорные моменты и замечания для тестировщика:**
  - Спорных моментов нет, реализация и все 103 проверки тестировщика полностью сходятся на спецификации FND-CFG-11.

---

## Отчёт тестировщика (agy2-test)

- **Ветка:** `pair2/tenant-base-domain`
- **Что сделано и проверено:**
  1. В модуле [packages/config/tests/tenant-base-domain.test.ts](../../../packages/config/tests/tenant-base-domain.test.ts) реализован исчерпывающий набор тестов (103 проверки), написанный строго по тексту спецификации FND-CFG-11 без обращения к исходному коду реализации:
     - **Константы:**
       - `TENANT_BASE_DOMAIN_ENV` равна `'TENANT_BASE_DOMAIN'`.
       - `TENANT_BASE_DOMAIN_MAX_LENGTH` равна `189`.
     - **`parseTenantBaseDomain` (все 8 шагов спецификации):**
       - Не-строковые значения (`null`, `undefined`, числа, булевы значения, объекты, массивы, функции, символы, `bigint`) возвращают `{ field: 'baseDomain', reason: 'invalid_type' }`.
       - Пустые строки и строки только из пробелов/переводов строк возвращают `{ field: 'baseDomain', reason: 'required' }`.
       - Нормализация регистра без локали (`toLowerCase()`), удаление пробелов по краям.
       - Отклонение запрещённых символов URL (`://`, `/`, `:`, `@`, `?`, `#`) с `{ field: 'baseDomain', reason: 'invalid_value' }` (проверены `https://krona.example`, `krona.example:443`, `user@krona.example`, `krona.example?query=1` и др.).
       - Лимит длины `TENANT_BASE_DOMAIN_MAX_LENGTH` (189): ровно 189 символов принимается, 190 символов возвращает `too_long`.
       - Точка в начале, в конце или две точки подряд (`.krona.example`, `krona.example.`, `krona..example`) возвращают `invalid_value`.
       - Меньше двух частей через точку (`localhost`, `example`) возвращают `invalid_value`.
       - Требования к меткам (1–63 знака, только `a-z`, `0-9`, дефис не по краям; отсутствие двойных дефисов кроме `xn--`).
       - Разрешены Punycode-метки `xn--` (`xn--80ak6aa92e.xn--p1ai` принимается).
     - **`readTenantBaseDomain(env)`:**
       - Извлечение значения по ключу `TENANT_BASE_DOMAIN_ENV`.
       - Отсутствие ключа или пустое значение даёт отказ `required`.
       - Передача значения в `parseTenantBaseDomain` и прозрачный проброс ошибок.
       - Полная изоляция от `process.env`: подмена глобального `process.env.TENANT_BASE_DOMAIN` не влияет на результат работы функции.
     - **`buildTenantHost(label, baseDomain)`:**
       - Валидация метки организации через ядро (`normalizeTenantDomain` из `@krona/core`) и окончания через `parseTenantBaseDomain`.
       - Ошибки валидации метки (слишком короткое, зарезервированное имя `admin`/`api`/`krona`, запрещённые символы) и ошибки окончания возвращаются как есть.
       - Успешная сборка хоста: `buildTenantHost('Sushi-I-Gedza', 'krona.example')` → `'sushi-i-gedza.krona.example'`.
     - **`parseTenantHost(host, baseDomain)` (адрес запроса → имя организации):**
       - Проверка `baseDomain` через `parseTenantBaseDomain` (проброс ошибок).
       - Проверка типа `host` (`invalid_type` на не-строках).
       - Обрезка пробелов, приведение к нижнему регистру, отсечение порта (`:8443`, `:80`, `:443` и т.д.).
       - Совпадение с окончанием возвращает `{ field: 'host', reason: 'no_tenant' }` (главная страница платформы).
       - **Главная защита**: суффикс `.<baseDomain>` должен отделяться точкой (`evilkrona.example` при окончании `krona.example` даёт `foreign_host`, а не организацию `evil`). Полностью чужие домены также дают `foreign_host`.
       - Вложенные поддомены (`a.b.krona.example`) возвращают `{ field: 'host', reason: 'invalid_value' }`.
       - Оставшееся имя передаётся в `normalizeTenantDomain` ядра, ошибки транслируются напрямую (например, зарезервированные имена, недопустимые символы `x_y`), валидное имя возвращается в нижнем регистре.
  2. Все 103 теста в [packages/config/tests/tenant-base-domain.test.ts](../../../packages/config/tests/tenant-base-domain.test.ts) успешно пройдены.
  3. Дисциплина ролей (PAIRED-TESTING):
     - Изменения тестировщика производились строго в `packages/config/tests/**`.
     - Файлы реализации `packages/config/src/**` не исследовались и не модифицировались.
- **Гейт (полный локальный прогон на ветке):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test` — **ПРОЙДЕН** (168 test files passed, 1 skipped; 6322 passed, 0 failed; 103/103 в tenant-base-domain.test.ts).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов собраны успешно через Turborepo).
- **Спорные вопросы:**
  - Отсутствуют. Задание FND-CFG-11 реализовано полностью и в точном соответствии со спецификацией.
- Задача перенесена в `agents/pair2/done/`.

