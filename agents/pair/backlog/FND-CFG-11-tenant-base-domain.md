# FND-CFG-11 — ключ адреса сайта платформы и разбор адреса организации

> **В очереди.** Выдаётся полосе pair-1 после приёмки FND-CORE-25;
> при переносе в `agents/pair/coder-inbox/` эту шапку снять.
>
> Полоса `pair` (это pair-1; каталог `agents/pair/`, без цифры).
> Пакет `packages/config` — **чужой для полосы**: он принадлежит pair-2, а та стоит
> до сброса лимита подписки. Столкнуться не с кем.
> Ветка: `pair/tenant-base-domain`.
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
