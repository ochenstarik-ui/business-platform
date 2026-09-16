# FND-CFG-15 — ссылка из письма восстановления пароля

> Полоса `pair2`, пакет `packages/config` — свой для полосы. Ветка: `pair2/reset-link`.
> Кодер — только `packages/config/src/**`, тестировщик — только `packages/config/tests/**`.

## Зачем

Для восстановления пароля уже есть всё, кроме самого главного — **куда вести человека**:

- одноразовый секрет для ссылки (FND-CORE-26);
- адрес организации и окончание сайта платформы (FND-CFG-11);
- настройки почты (FND-CFG-13);
- сроки и пределы (FND-CFG-14).

Письмо должно содержать ссылку вида `https://sushi-i-gedza.krona.example/reset-password?token=…`.
Собирать её из кусков в коде письма нельзя: ошибка в одном месте — и человек уходит на чужой
адрес или на главную страницу. Значит, одна функция, собирающая ссылку, и одна, разбирающая её
обратно на проверке.

Проверено поиском: `reset-password`, `buildResetLink`, `RESET_PATH` в `packages` и `apps`
не встречаются; в `packages/config/src/tenant-base-domain.ts` есть `buildTenantHost`
и `parseTenantHost`, на них и опираемся.

## Что сделать

Новый файл `packages/config/src/reset-link.ts`, экспорт из `packages/config/src/index.ts`
тем же способом, что соседние файлы пакета (`export * from …`). Импорт из `@krona/core` —
с построчным `/* eslint-disable boundaries/dependencies */`, как в соседях.

```
export const RESET_LINK_PATH = '/reset-password';
export const RESET_LINK_TOKEN_PARAM = 'token';

export function buildPasswordResetLink(input: {
  readonly tenantDomain: string;
  readonly baseDomain: string;
  readonly secret: string;
}): Result<string, ValidationError>;

export function parsePasswordResetLink(
  link: unknown,
  baseDomain: string,
): Result<{ readonly tenantDomain: string; readonly secret: string }, ValidationError>;
```

### `buildPasswordResetLink`

1. `tenantDomain` и `baseDomain` — через `buildTenantHost` (FND-CFG-11); её отказ вернуть как есть.
2. `secret` — через `hashOneTimeSecret`... **нет**: хешировать здесь ничего не нужно.
   Проверить формат самим `normalizeRecoveryCode`? Тоже нет. Секрет проверяется так:
   ровно 43 знака алфавита `base64url` (`A-Z a-z 0-9 - _`), иначе
   `{ field: 'secret', reason: 'invalid_format' }`. Это тот же формат, что выдаёт
   `issueOneTimeSecret` (FND-CORE-26). Пробелы не обрезать.
3. Успех — строка `https://<хост>/reset-password?token=<секрет>`. Схема всегда `https`.
   Секрет подставляется через `encodeURIComponent`.

### `parsePasswordResetLink`

Отказы — `{ field: 'link', reason }`, кроме случая, когда отказ пришёл из `parseTenantHost`
(его возвращать как есть). Порядок:

1. `link` не строка — `invalid_type`.
2. Строка не разбирается как ссылка (`new URL` бросает) — `invalid_value`.
3. Схема не `https` — `invalid_value`. Ссылка на `http` в письме недопустима.
4. Путь не равен `RESET_LINK_PATH` — `invalid_value`. Сравнивать точно, без учёта
   завершающей косой черты: `/reset-password/` — отказ.
5. Хост — через `parseTenantHost(host, baseDomain)`; её отказ вернуть как есть
   (в том числе `foreign_host` и `no_tenant`).
6. Параметра `token` нет, он пуст или их несколько — `invalid_value`.
7. Значение `token` не проходит проверку формата секрета — `invalid_format`.
8. Успех — `{ tenantDomain, secret }`.

## Чего не делать

- Письма, шаблоны, отправку, базу — не делать.
- `tenant-base-domain.ts` не менять.
- Свой разбор хоста не писать: только `parseTenantHost`.

## Тестировщику

Проверки по тексту задачи, не подглядывая в реализацию. Закрепить:

- **главное**: собранная ссылка разбирается обратно в те же адрес организации и секрет
  (полный оборот) для десятка разных секретов и адресов;
- **чужой хост**: ссылка на `https://sushi-i-gedza.evilkrona.example/reset-password?token=…`
  при окончании `krona.example` — отказ `foreign_host` из `parseTenantHost`, а не успех;
- `http://` вместо `https://` — `invalid_value`;
- путь `/reset-password/`, `/reset`, `/reset-password/extra` — `invalid_value`;
- `token` отсутствует, пуст, повторён дважды — `invalid_value`;
- секрет из 42 и 44 знаков, со знаком `+`, `/`, `=`, с пробелом по краю — `invalid_format`
  и при сборке, и при разборе;
- ссылка на сам сайт без организации (`https://krona.example/reset-password?token=…`) —
  `no_tenant` из `parseTenantHost`;
- отказ по окончанию сайта (пустое, `localhost`, со схемой) приходит из `parseTenantBaseDomain`;
- `RESET_LINK_PATH` и `RESET_LINK_TOKEN_PARAM` — именованные величины, ссылка собирается из них.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта
(`../../../packages/config/...`).
