# FND-CORE-28 — второй фактор: одноразовый код из приложения (TOTP)

> Полоса `pair` (это pair-1; каталог `agents/pair/`, без цифры).
> Пакет `packages/core`. Ветка: `pair/totp`.
> Кодер — только `packages/core/src/**`, тестировщик — только `packages/core/tests/**`.

## Зачем

Владелец решил 2026-09-15: вход как в Битрикс24 — адрес организации, почта и пароль,
затем **код второго фактора**, если он включён. Каждый пользователь включает его себе сам,
администратор может потребовать его для всей организации (7 дней на подключение)
и сбросить у отдельного пользователя. Под это в базе уже лежат `tenants.mfa_required`
и `mfa_required_since` (FND-API-42).

Код берётся из приложения-аутентификатора (Google Authenticator, Яндекс Ключ и подобные) —
это стандарт TOTP. Задача — **только чистое ядро**: секрет, вычисление и проверка кода.
Хранение секрета, экран подключения и шаг входа — следующие задачи.

Ревью замысла входа (Fable) отдельно требует: **один и тот же код нельзя принять дважды**.
Иначе подсмотренный код работает все 30 секунд своего окна.

Проверено поиском: `totp`, `hotp`, `otpauth`, `mfa`, `2fa`, RFC 4226/6238 в `packages` и `apps`
не встречаются. `node:crypto` в ядре уже используется (`paging.ts`, `identity.ts`, `events.ts`).

## Что сделать

Новый файл `packages/core/src/totp.ts`, экспорт из `packages/core/src/index.ts`.

```
export const TOTP_SECRET_BYTES = 20;
export const TOTP_DIGITS = 6;
export const TOTP_PERIOD_SECONDS = 30;

export type RandomBytes = (size: number) => Uint8Array;   // уже экспортирован из one-time-secret — переиспользовать, не объявлять второй раз

export function generateTotpSecret(randomBytes: RandomBytes): string;
export function decodeTotpSecret(secret: unknown): Result<Uint8Array, ValidationError>;
export function computeHotp(key: Uint8Array, counter: number): string;
export function totpStep(now: Date): number;
export function verifyTotp(input: {
  readonly code: unknown;
  readonly secret: string;
  readonly now: Date;
  readonly lastUsedStep: number | null;
}): Result<{ readonly step: number }, ValidationError>;
export function buildTotpUri(input: {
  readonly issuer: string;
  readonly account: string;
  readonly secret: string;
}): string;
```

### Секрет

- `generateTotpSecret` берёт ровно `TOTP_SECRET_BYTES` байт **одним** вызовом `randomBytes`
  и кодирует их в Base32 по RFC 4648: алфавит `A–Z` и `2–7`, заглавные, **без** `=`.
  20 байт дают ровно 32 знака. Вернул не 20 байт — бросить `Error` (ошибка программиста).
  Одной строкой в JSDoc: в рабочем коде передаётся `crypto.randomBytes`, `Math.random` непригоден.
- `decodeTotpSecret` — обратное. Отказы `{ field: 'secret', reason }`: не строка — `invalid_type`;
  не ровно 32 знака из алфавита Base32 заглавными — `invalid_format`. Пробелы и строчные
  **не** исправлять: секрет хранит сервер, а не вводит человек.

### Вычисление

- `computeHotp(key, counter)` — RFC 4226: HMAC-SHA1 от счётчика в 8 байтах big-endian,
  динамическое усечение, остаток от деления на 10^6, **с ведущими нулями** до 6 знаков.
- `totpStep(now)` — `Math.floor(now.getTime() / 1000 / TOTP_PERIOD_SECONDS)`.

### Проверка — порядок важен

Отказы `{ field: 'code', reason }` (кроме п. 2):

1. `code` не строка — `invalid_type`; не ровно 6 цифр ASCII `0–9` — `invalid_format`.
   Пробелы не обрезать: приложение показывает код без них, а экран ввода обрежет сам.
2. `secret` не проходит `decodeTotpSecret` — её отказ как есть.
3. Сравнить с кодами шагов `текущий − 1`, `текущий`, `текущий + 1` — это допуск на расхождение
   часов в одно окно. Сравнение **за постоянное время**, и проверяются **все три** шага,
   без выхода на первом совпадении.
4. Ни один не совпал — `invalid`.
5. Совпал шаг, который **не больше** `lastUsedStep` — `replayed`. Код уже был принят,
   второй раз его принимать нельзя.
6. Иначе — успех, `{ step }` совпавшего шага. Вызывающий сохранит его как новый `lastUsedStep`
   в той же транзакции. Одной строкой в JSDoc.

### Ссылка для приложения

`buildTotpUri` → `otpauth://totp/<issuer>:<account>?secret=<secret>&issuer=<issuer>&algorithm=SHA1&digits=6&period=30`,
где `issuer` и `account` пропущены через `encodeURIComponent`. Проверку входных данных сюда не встраивать.

## Чего не делать

- Хранение секрета, шифрование секрета в базе, экран подключения, QR-код, шаг входа — не делать.
- SHA-256, 8 знаков, другой период — не делать: приложения ждут значения по умолчанию.
- `Date.now`, `Math.random` и прочие скрытые источники внутри — не использовать.

## Тестировщику

Проверки по тексту задачи, не подглядывая в реализацию. Эталоны — из самих RFC:

- RFC 4226, приложение D: ключ — ASCII-строка `12345678901234567890`, счётчики 0–9 дают
  `755224`, `287082`, `359152`, `969429`, `338314`, `254676`, `287922`, `162583`, `399871`, `520489`;
- RFC 6238, приложение B (SHA-1), тот же ключ, последние 6 знаков восьмизначных эталонов:
  время 59 с — `287082`; 1111111109 — `081804`; 1111111111 — `050471`; 1234567890 — `005924`;
  2000000000 — `279037`; 20000000000 — `353130`;
- Base32 этого ключа — `GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ`: `decodeTotpSecret` возвращает исходные байты,
  а `generateTotpSecret` с поддельным `randomBytes`, отдающим эти байты, возвращает эту строку;
- ведущий ноль сохраняется (`005924`, `081804`);
- **главное**: код текущего шага при `lastUsedStep`, равном этому шагу, — `replayed`;
  при `lastUsedStep` на шаг меньше — успех с этим шагом;
- коды шагов −1 и +1 принимаются, −2 и +2 — `invalid`;
- неверный код при уже использованном шаге — `invalid`, а не `replayed`;
- `'12345'`, `'1234567'`, `' 123456'`, `'12345a'`, цифры не ASCII — `invalid_format`;
- секрет строчными, с `=`, 31 и 33 знака — отказ `invalid_format` с `field: 'secret'`;
- `randomBytes` вызывается один раз с аргументом `20`; 19 байт — исключение;
- в `buildTotpUri` пробел и `@` в `issuer`/`account` закодированы.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта
(`../../../packages/core/...`).
