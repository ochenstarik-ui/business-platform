# FND-CFG-13 — настройки почты для писем платформы

> Полоса `pair2`, пакет `packages/config` — свой для полосы. Ветка: `pair2/smtp-config`.
> Кодер — только `packages/config/src/**`, тестировщик — только `packages/config/tests/**`.

## Зачем

Владелец решил 2026-09-15: **восстановление пароля делается сразу**, в первой версии входа.
Для этого платформа должна отправлять письма. Одноразовый секрет для ссылки уже есть
(FND-CORE-26), отправки писем в коде нет совсем.

Отправлять будем через почтовый сервер хостинга (SMTP, порты 465 и 587). Прежде чем писать
отправку, нужны **проверенные настройки**: адрес сервера, порт, способ шифрования,
учётная запись, пароль и адрес отправителя. Пароль в них — секрет: его нельзя ни вывести
в журнал, ни вернуть в тексте ошибки.

Проверено поиском: `smtp`, `nodemailer`, `mailer`, `MAIL_FROM` в `packages` и `apps` не встречаются
(кроме `smtp` в списке зарезервированных адресов организаций — это другое). Ключей SMTP
в `.env.example` нет.

## Что сделать

Новый файл `packages/config/src/smtp-config.ts`, экспорт из `packages/config/src/index.ts`
тем же способом, что `tenant-base-domain.ts` (`export * from …`). Импорт из `@krona/core` — с тем же
построчным `/* eslint-disable boundaries/dependencies */`, что в `database-url.ts`.

```
export const SMTP_ENV: Readonly<{
  host: 'SMTP_HOST'; port: 'SMTP_PORT'; user: 'SMTP_USER';
  password: 'SMTP_PASSWORD'; from: 'SMTP_FROM';
}>;

export type SmtpSecurity = 'implicit_tls' | 'starttls';

export type SmtpConfig = Readonly<{
  host: string;
  port: 465 | 587;
  security: SmtpSecurity;
  user: string;
  password: string;
  from: string;
}>;

export function readSmtpConfig(
  env: Readonly<Record<string, string | undefined>>,
): Result<SmtpConfig, ValidationError>;

export function describeSmtpConfig(config: SmtpConfig): Readonly<Record<string, string | number>>;
```

### `readSmtpConfig(env)`

Отказы — `{ field: <имя ключа окружения>, reason }`, **первый** найденный. Порядок полей:
`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`.

Во всех случаях значение, пустое после обрезки пробелов, — **отсутствующее**, как в `readEnv`
после FND-CFG-12.

1. **`SMTP_HOST`** — нет: `required`. Обрезать, нижний регистр без локали. Есть `://`, `/`, `:`,
   `@`, пробел — `invalid_value`. Длиннее 253 — `invalid_value`. Меньше двух частей через точку,
   пустая часть, часть длиннее 63 знаков, знаки кроме `a-z`, `0-9`, `-`, дефис по краю части —
   `invalid_value`.
2. **`SMTP_PORT`** — нет: **465 по умолчанию**. Иначе строго `465` или `587` (после обрезки);
   `25`, `2525`, `465.0`, `+465`, ` 587x` — `invalid_value`. Нешифрованный порт 25 не принимается:
   письма со ссылкой сброса пароля по открытому каналу не уходят.
   `security`: 465 — `implicit_tls`, 587 — `starttls`.
3. **`SMTP_USER`** — нет: `required`; значение — обрезанное.
4. **`SMTP_PASSWORD`** — нет: `required`; значение — **как есть**, без обрезки.
5. **`SMTP_FROM`** — нет: `required`; значение проверяется `normalizeLoginEmail` из `@krona/core`,
   её отказ — `{ field: 'SMTP_FROM', reason: 'invalid_value' }`, успех — её результат.

Результат заморожен. `process.env` модуль не читает — окружение приходит параметром.

**Ни в одном отказе нет значения поля** — ни пароля, ни остальных: в `details` только `field` и `reason`.

### `describeSmtpConfig(config)`

Для журнала при запуске: `host`, `port`, `security`, `user`, `from` — как есть, `password` — строка
`'[redacted]'`. Результат заморожен.

## Чего не делать

- Отправку писем, шаблоны, очередь, `nodemailer` — не делать; зависимостей не добавлять.
- `apps/api/.env.example` и прочие пакеты не трогать.
- Реальный пароль тестового ящика нигде не писать: в проверках — вымышленные значения.

## Тестировщику

Проверки по тексту задачи, не подглядывая в реализацию. Закрепить:

- **главное**: ни в одном отказе, ни в `JSON.stringify` отказа, ни в выводе `describeSmtpConfig`
  нет значения `SMTP_PASSWORD` — проверка на уникальную строку-метку в пароле;
- полный верный набор → ожидаемый замороженный `SmtpConfig`, `SMTP_HOST` в нижнем регистре;
- порт: отсутствует → 465 и `implicit_tls`; `587` → `starttls`; `25`, `2525`, `465.0`, `+465` — `invalid_value`;
- пустые и пробельные значения обязательных ключей — `required` с именем ключа;
- порядок отказов: при отсутствии и `SMTP_HOST`, и `SMTP_FROM` — отказ по `SMTP_HOST`;
- `SMTP_HOST`: `https://smtp.example.com`, `smtp.example.com:465`, `localhost`, `smtp..example.com`,
  `-smtp.example.com` — `invalid_value`;
- `SMTP_PASSWORD` с пробелами по краям сохраняется как есть;
- `SMTP_FROM` `Help@Example.RU` → `help@example.ru`; `not-an-email` — `invalid_value`;
- модуль не читает `process.env`: подмена `process.env.SMTP_HOST` не меняет результат.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта
(`../../../packages/config/...`).

## Отчёт кодера (agy2-codex)

- **Ветка:** `pair2/smtp-config`
- **Что сделано в [`../../../packages/config/src/smtp-config.ts`](../../../packages/config/src/smtp-config.ts) и [`../../../packages/config/src/index.ts`](../../../packages/config/src/index.ts):**
  1. Экспортирована константа `SMTP_ENV` (`host: 'SMTP_HOST'`, `port: 'SMTP_PORT'`, `user: 'SMTP_USER'`, `password: 'SMTP_PASSWORD'`, `from: 'SMTP_FROM'`), замороженная через `Object.freeze`.
  2. Экспортированы типы `SmtpSecurity` (`'implicit_tls' | 'starttls'`) и `SmtpConfig` (`Readonly<{ host: string; port: 465 | 587; security: SmtpSecurity; user: string; password: string; from: string; }>`).
  3. Реализована функция `readSmtpConfig(env)`:
     - Окружение читается только из аргумента `env` (без чтения `process.env`).
     - Пустые и пробельные значения считаются отсутствующими (`isAbsent`).
     - Строгий порядок валидации полей: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` — возвращается первый найденный отказ.
     - `SMTP_HOST`: отсутствие -> `{ field: 'SMTP_HOST', reason: 'required' }`; обрезка и приведение к нижнему регистру без локали; запрещены `://`, `/`, `:`, `@`, любые пробельные знаки (`invalid_value`); длина > 253 (`invalid_value`); разбиение по точкам: менее 2 частей, пустая часть, метка > 63 знаков, символы вне `[a-z0-9-]`, дефисы по краям части -> `{ field: 'SMTP_HOST', reason: 'invalid_value' }`.
     - `SMTP_PORT`: отсутствие -> порт 465 по умолчанию, `security: 'implicit_tls'`. При наличии строго `'465'` (`implicit_tls`) или `'587'` (`starttls`) после обрезки. Любые другие значения (`'25'`, `'2525'`, `'465.0'`, `'+465'`, `' 587x'` и др.) -> `{ field: 'SMTP_PORT', reason: 'invalid_value' }`.
     - `SMTP_USER`: отсутствие -> `{ field: 'SMTP_USER', reason: 'required' }`; сохраняется обрезанное значение.
     - `SMTP_PASSWORD`: отсутствие -> `{ field: 'SMTP_PASSWORD', reason: 'required' }`; сохраняется как есть, без обрезки пробелов.
     - `SMTP_FROM`: отсутствие -> `{ field: 'SMTP_FROM', reason: 'required' }`; валидируется и нормализуется через `normalizeLoginEmail` из `@krona/core`, при любой ошибке возвращается `{ field: 'SMTP_FROM', reason: 'invalid_value' }`.
     - Результат `SmtpConfig` заморожен через `Object.freeze`.
     - Ни в одном отказе (`ValidationError`) не содержится значение поля (в `details` только `field` и `reason`).
  4. Реализована функция `describeSmtpConfig(config)`:
     - Возвращает объект с полями `host`, `port`, `security`, `user`, `from` как есть, а `password` замаскирован строкой `'[redacted]'`.
     - Результат заморожен через `Object.freeze`.
  5. В [`../../../packages/config/src/index.ts`](../../../packages/config/src/index.ts) добавлен `export * from './smtp-config.js'`.
  6. Соблюдены границы ролей (PAIRED-TESTING): файлы `tests/**` кодером не просматривались и не изменялись.
- **Гейт:**
  - `npm run lint`: ✅ 0 ошибок
  - `npm run typecheck`: ✅ 0 ошибок
  - `npm test`: ✅ 168 файлов тестов (6379 проверок) пройдены, 0 ошибок
  - `npm run build`: ✅ 15 пакетов собрано успешно
- **Что спорно:**
  - Спорных моментов нет, все требования и инварианты постановки выполнены в точности.
