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

## Отчёт кодера (agy2-codex)

- **Ветка:** `pair2/reset-link`
- **Что сделано в [`../../../packages/config/src/reset-link.ts`](../../../packages/config/src/reset-link.ts) и [`../../../packages/config/src/index.ts`](../../../packages/config/src/index.ts):**
  1. Экспортированы именованные константы:
     - `RESET_LINK_PATH = '/reset-password'`
     - `RESET_LINK_TOKEN_PARAM = 'token'`
  2. Реализована функция `buildPasswordResetLink(input)`:
     - `tenantDomain` и `baseDomain` проверяются и собираются через `buildTenantHost(input?.tenantDomain, input?.baseDomain)`, отказ возвращается как есть.
     - `secret` проверяется на точный формат 43 символов base64url (`/^[A-Za-z0-9_-]{43}$/`) без обрезки пробелов; при несоответствии возвращается отказ `{ field: 'secret', reason: 'invalid_format' }`.
     - При успехе формируется строка `https://${host}${RESET_LINK_PATH}?${RESET_LINK_TOKEN_PARAM}=${encodeURIComponent(secret)}` со схемой `https` и именованными константами.
  3. Реализована функция `parsePasswordResetLink(link, baseDomain)`:
     - Все отказы, кроме отказов из `parseTenantHost`, имеют вид `{ field: 'link', reason }`.
     - Соблюдён точный порядок валидации:
       1. `link` не строка — `{ field: 'link', reason: 'invalid_type' }`.
       2. Строка не разбирается как URL (`new URL` бросает) — `{ field: 'link', reason: 'invalid_value' }`.
       3. Схема не `https:` — `{ field: 'link', reason: 'invalid_value' }`.
       4. Путь не равен строго `RESET_LINK_PATH` (`/reset-password`, без учёта завершающего слеша: `/reset-password/` — отказ) — `{ field: 'link', reason: 'invalid_value' }`.
       5. Хост проверяется через `parseTenantHost(url.host, baseDomain)`, отказ возвращается как есть (включая `foreign_host` и `no_tenant`, а также ошибки `baseDomain` из `parseTenantBaseDomain`).
       6. Параметр `token` отсутствует, пуст (`''`) или их несколько — `{ field: 'link', reason: 'invalid_value' }`.
       7. Значение `token` не проходит проверку формата секрета (43 символа base64url) — `{ field: 'link', reason: 'invalid_format' }`.
       8. При успехе возвращается замороженный объект `Object.freeze({ tenantDomain: hostResult.value, secret })`.
  4. В [`../../../packages/config/src/index.ts`](../../../packages/config/src/index.ts) добавлен реэкспорт `export * from './reset-link.js'`.
  5. Все заглушки «не реализовано» убраны, реализация завершена полностью.
  6. Соблюдены границы ролей (PAIRED-TESTING): файлы `tests/**` кодером не читались и не изменялись.
- **Гейт:**
  - `npm run lint`: ✅ 0 ошибок.
  - `npm run typecheck`: ✅ 0 ошибок.
  - `npm test`: ✅ 175 файлов тестов (6932 проверок) пройдены, 0 фейлов.
  - `npm run build`: ✅ 15 пакетов собраны успешно.
- **Что спорно:**
  - Спорных моментов нет, все требования и инварианты постановки соблюдены в точности.

## Отчёт тестировщика (agy2-test)

- **Ветка:** `pair2/reset-link`
- **Что проверено в [`../../../packages/config/tests/reset-link.test.ts`](../../../packages/config/tests/reset-link.test.ts):**
  1. **Экспорты и именованные константы:**
     - `RESET_LINK_PATH` экспортирован и равен `'/reset-password'`.
     - `RESET_LINK_TOKEN_PARAM` экспортирован и равен `'token'`.
     - Функция `buildPasswordResetLink` экспортирована.
     - Функция `parsePasswordResetLink` экспортирована.
  2. **Сборка ссылки (`buildPasswordResetLink`):**
     - Успешная генерация валидной ссылки со схемой `https://`, хостом организации, путем `RESET_LINK_PATH` и параметром `RESET_LINK_TOKEN_PARAM`.
     - Нормализация `tenantDomain` и `baseDomain` (обрезка пробелов и приведение к нижнему регистру) через `buildTenantHost`.
     - Кодирование секрета через `encodeURIComponent`.
     - Валидация `tenantDomain` и проброс отказов из `buildTenantHost` (`reserved`, `too_short`, `too_long`, `invalid_character`, `invalid_hyphen`).
     - Валидация `baseDomain` и проброс отказов из `parseTenantBaseDomain` (`required`, `invalid_value` для localhost и ссылок со схемой).
     - Строгая валидация формата секрета: ровно 43 символа base64url (`A-Z`, `a-z`, `0-9`, `-`, `_`); отказ `{ field: 'secret', reason: 'invalid_format' }` при длине 42 и 44 знака, наличии знаков `+`, `/`, `=`, спецсимволов, не-ASCII символов, а также пробелов по краям (пробелы не обрезаются).
  3. **Разбор ссылки (`parsePasswordResetLink`):**
     - Строгий порядок проверок с отказами `{ field: 'link', reason }`:
       1. `link` не является строкой (`null`, `undefined`, числа, объекты, массивы, функции, символы, булевы) -> `invalid_type`.
       2. Строка не парсится как URL (`''`, `'   '`, невалидный URL) -> `invalid_value`.
       3. Схема не `https` (`http`, `ws`, `wss`, `ftp`) -> `invalid_value`.
       4. Путь не равен строго `RESET_LINK_PATH` (`/reset-password/` со слешем, `/reset`, `/reset-password/extra`, `/resetpassword`) -> `invalid_value`.
       5. Проверка хоста через `parseTenantHost(host, baseDomain)` с пробросом отказов как есть:
          - Чужой хост (`foreign_host`), включая защиту от `evilkrona.example`.
          - Ссылка на главный сайт без организации (`no_tenant`).
          - Вложенные поддомены (`invalid_value`).
          - Ошибки валидации имени организации (`too_short`, `reserved`).
          - Ошибки `baseDomain` (`required`, `invalid_value`).
       6. Параметр `token` отсутствует, пуст (`?token=`) или повторен несколько раз (`?token=...&token=...`) -> `invalid_value`.
       7. Формат `token` не соответствует 43 знакам base64url (42/44 символа, символы `+`, `/`, `=`, пробелы) -> `invalid_format`.
       8. При успехе возвращается замороженный объект `Object.freeze({ tenantDomain, secret })`.
     - Нормализация регистра хоста при разборе и корректная обработка порта.
  4. **Полный оборот (Round-trip):**
     - 12 различных комбинаций `tenantDomain` (минимальная длина 3, максимальная 63, цифры, дефисы), `baseDomain` (включая punycode) и секретов (с дефисами и подчеркиваниями на разных позициях) успешно собираются и разбираются обратно в идентичные значения `tenantDomain` и `secret`.
     - Корректный оборот при наличии внешних пробелов и смешанного регистра во входных данных сборки.
  5. **Дисциплина ролей (PAIRED-TESTING):**
     - Все тесты написаны исключительно в `packages/config/tests/reset-link.test.ts` по тексту задания, без просмотра реализации в `packages/config/src/**`.
- **Гейт (полный прогон на ветке `pair2/reset-link`):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test` — **ПРОЙДЕН** (176 тестовых файлов успешно, 1 пропущен; 7008 проверок пройдено, 0 падений; 76/76 проверок в `reset-link.test.ts`).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов монорепозитория успешно собраны через Turborepo).
- **Спорные вопросы:**
  - Отсутствуют. Требования спецификации FND-CFG-15 полностью выполнены.
- Задача перенесена в `agents/pair2/done/`.
