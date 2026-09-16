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
