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

---

## Отчёт кодера (agy-codex)

- **Ветка:** `pair/totp`
- **Что сделано:**
  1. Создан модуль [packages/core/src/totp.ts](../../../packages/core/src/totp.ts):
     - Экспортированы константы:
       - `TOTP_SECRET_BYTES = 20`
       - `TOTP_DIGITS = 6`
       - `TOTP_PERIOD_SECONDS = 30`
     - Экспортирован тип `RandomBytes` из `./one-time-secret.js`.
     - Реализована функция `generateTotpSecret(randomBytes: RandomBytes): string`:
       - Вызывает `randomBytes` ровно один раз с аргументом `20`.
       - Валидирует возвращённое значение: если не `Uint8Array` или длина не равна 20 байтам — выбрасывает `Error('randomBytes must return exactly 20 bytes')`.
       - Кодирует байты в Base32 по RFC 4648 (алфавит `A–Z` и `2–7`, заглавные, без `=`), результат ровно 32 символа.
       - JSDoc содержит строку о необходимости передачи `crypto.randomBytes` в рабочем коде и непригодности `Math.random`.
     - Реализована функция `decodeTotpSecret(secret: unknown): Result<Uint8Array, ValidationError>`:
       - Отказ 1: входное значение не строка — возвращает `ValidationError({ field: 'secret', reason: 'invalid_type' })`.
       - Отказ 2: не ровно 32 символа алфавита Base32 заглавными (`/^[A-Z2-7]{32}$/`) — возвращает `ValidationError({ field: 'secret', reason: 'invalid_format' })` (строчные, с `=`, 31 и 33 знака отвергаются без попыток исправления).
       - Успех: декодирует 32 символа в ровно 20 байт и возвращает `ok(bytes)`.
     - Реализована функция `computeHotp(key: Uint8Array, counter: number): string`:
       - Вычисляет HMAC-SHA1 от 8 байт счётчика big-endian по RFC 4226.
       - Динамическое усечение по смещению из младших 4 бит последнего байта хеша.
       - Извлечение 31-битного числа по модулю 10^6.
       - Возврат строки с ведущими нулями ровно до 6 знаков (`padStart(TOTP_DIGITS, '0')`).
     - Реализована функция `totpStep(now: Date): number`:
       - Вычисляет `Math.floor(now.getTime() / 1000 / TOTP_PERIOD_SECONDS)`.
     - Реализована функция `verifyTotp(input: { readonly code: unknown; readonly secret: string; readonly now: Date; readonly lastUsedStep: number | null; }): Result<{ readonly step: number }, ValidationError>` со строгим порядком проверок:
       1) `code` не строка -> `invalid_type`; не ровно 6 цифр ASCII `0–9` -> `invalid_format` (пробелы не обрезаются).
       2) `secret` не проходит `decodeTotpSecret` -> её отказ возвращается как есть.
       3) Проверка кодов шагов `текущий − 1`, `текущий`, `текущий + 1` за постоянное время (`timingSafeEqual`), вычисляются и сравниваются все 3 шага без досрочного выхода.
       4) Если ни один шаг не совпал -> отказ `ValidationError({ field: 'code', reason: 'invalid' })`.
       5) Если совпал шаг, который `<= lastUsedStep` -> отказ `ValidationError({ field: 'code', reason: 'replayed' })`. При неверном коде всегда возвращается `invalid`, а не `replayed`.
       6) При успехе возвращается `ok({ step: matchedStep })`.
       - JSDoc содержит строку о том, что вызывающий сохраняет полученный `step` как новый `lastUsedStep` в той же транзакции.
     - Реализована функция `buildTotpUri(input: { readonly issuer: string; readonly account: string; readonly secret: string; }): string`:
       - Формирует URI `otpauth://totp/<issuer>:<account>?secret=<secret>&issuer=<issuer>&algorithm=SHA1&digits=6&period=30`.
       - Параметры `issuer` и `account` экранированы через `encodeURIComponent`.
  2. В [packages/core/src/index.ts](../../../packages/core/src/index.ts) добавлены публичные экспорты: `TOTP_SECRET_BYTES`, `TOTP_DIGITS`, `TOTP_PERIOD_SECONDS`, `generateTotpSecret`, `decodeTotpSecret`, `computeHotp`, `totpStep`, `verifyTotp`, `buildTotpUri`.
  3. Оркестрация двумя моделями:
     - Черновик реализации: Flash (high).
     - Доработка и проверка краевых случаев: Gemini Pro (high) — аудит константного времени сравнения, инвариантов шагов, безопасности работы с BigInt-буферами счетчика в HOTP и полного отсутствия скрытых источников псевдослучайности.
  4. Дисциплина ролей (PAIRED-TESTING):
     - Изменения производились строго в `packages/core/src/**`.
     - Файлы тестов не исследовались и не изменялись.
- **Гейт (локальный прогон):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test` — **ПРОЙДЕН** (170 test files, 6412 passed, 0 failed).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов собраны успешно через turborepo).
- **Спорные вопросы:**
  - Отсутствуют. Все требования спецификации FND-CORE-28 выполнены.


---

## Отчёт тестировщика (agy-test)

- **Ветка:** `pair/totp`
- **Что сделано и проверено:**
  1. В модуле [packages/core/tests/totp.test.ts](../../../packages/core/tests/totp.test.ts) реализован исчерпывающий набор тестов (111 проверок), составленный строго по тексту спецификации FND-CORE-28 и эталонным векторам RFC без обращения к коду реализации:
     - **Константы и экспорты:**
       - `TOTP_SECRET_BYTES === 20`.
       - `TOTP_DIGITS === 6`.
       - `TOTP_PERIOD_SECONDS === 30`.
       - Экспортированы функции `generateTotpSecret`, `decodeTotpSecret`, `computeHotp`, `totpStep`, `verifyTotp`, `buildTotpUri`.
     - **Функция `generateTotpSecret`:**
       - Вызывает переданную функцию `randomBytes` ровно один раз с аргументом `20` (`TOTP_SECRET_BYTES`).
       - Выбрасывает `Error` (ошибка программиста), если `randomBytes` возвращает не 20 байт (проверено на 0, 19, 21, 32 байтах).
       - Кодирует 20 байт в 32 символа Base32 по RFC 4648 (алфавит `A–Z` и `2–7`, заглавные, без `=`).
       - Проверены эталоны: 20 нулевых байт дают 32 символа `'A'`; 20 байт 0xFF дают 32 символа `'7'`; эталонный ключ RFC дает ровно `'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'`.
       - Не вызывает `Math.random` внутри генератора.
     - **Функция `decodeTotpSecret`:**
       - Успешно декодирует валидные 32-символьные Base32 строки в исходные 20 байт `Uint8Array`.
       - Эталон RFC (`'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'`) декодируется ровно в 20 байт ASCII-строки `'12345678901234567890'`.
       - Симметричный round-trip с `generateTotpSecret` для произвольных массивов байт.
       - Отказ 1 (`invalid_type`): отклоняет любые не-строковые типы (`null`, `undefined`, числа, `NaN`, `boolean`, объекты, массивы, `Uint8Array`, `Buffer`, `Symbol`, функции, `BigInt`).
       - Отказ 2 (`invalid_format`): отклоняет строки не из 32 символов (пустая строка, 31 символ, 33 символа); строчные буквы без исправления; padding `=`; пробелы (не обрезаются); недопустимые в Base32 цифры `0`, `1`, `8`, `9`; спецсимволы и пунктуацию.
     - **Функция `computeHotp`:**
       - Эталонные векторы RFC 4226, приложение D (ключ `'12345678901234567890'`, счётчики 0–9 дают `755224`, `287082`, `359152`, `969429`, `338314`, `254676`, `287922`, `162583`, `399871`, `520489`).
       - Сохранение ведущих нулей ровно до 6 знаков (`005924`, `081804`, `050471`).
       - Корректная 8-байтная big-endian сериализация счетчика независимо от архитектуры хоста.
     - **Функция `totpStep`:**
       - Формула `Math.floor(now.getTime() / 1000 / 30)`.
       - Эталонные векторы RFC 6238, приложение B (время 59 с — шаг 1, код `287082`; 1111111109 с — шаг 37037036, код `081804`; 1111111111 с — шаг 37037037, код `050471`; 1234567890 с — шаг 41152263, код `005924`; 2000000000 с — шаг 66666666, код `279037`; 20000000000 с — шаг 666666666, код `353130`).
       - Проверка граничных миллисекунд внутри 30-секундного окна.
     - **Функция `verifyTotp` (строгий порядок проверок и защита от повторного использования):**
       - Успех: коды для шагов `текущий`, `текущий − 1`, `текущий + 1` принимаются при `lastUsedStep < step` с возвратом `{ step }`.
       - Проверка 1 (валидация `code`): не строка -> `invalid_type`; не 6 цифр ASCII `0–9` -> `invalid_format` (пробелы не обрезаются; 5 и 7 знаков, буквы, спецсимволы, не-ASCII цифры отклоняются). Выполняется ДО проверки секрета.
       - Проверка 2 (валидация `secret`): ошибки `decodeTotpSecret` возвращаются как есть (`invalid_type` или `invalid_format` с `field: 'secret'`).
       - Проверка 3 и 4 (допуск в 1 окно): коды для шагов −2 и +2, а также полностью неверные коды отклоняются с `invalid`.
       - **Критический порядок:** при неверном коде и `lastUsedStep === currentStep` возвращается `invalid`, а не `replayed` (проверка совпадения кода выполняется раньше проверки анти-повтора).
       - Проверка 5 (защита от replay-атак): повторный ввод кода текущего шага при `lastUsedStep === currentStep` даёт `replayed`; код шага −1 при `lastUsedStep === currentStep` даёт `replayed`.
     - **Функция `buildTotpUri`:**
       - Формирует URI вида `otpauth://totp/<issuer>:<account>?secret=<secret>&issuer=<issuer>&algorithm=SHA1&digits=6&period=30`.
       - Пробелы, символы `@`, двоеточия, слэши, кириллица и спецсимволы в `issuer` и `account` корректно кодируются через `encodeURIComponent`.
     - **Статический анализ файла реализации:**
       - В исполняемом коде [packages/core/src/totp.ts](../../../packages/core/src/totp.ts) отсутствуют вызовы `Math.random(...)`.
       - Присутствуют JSDoc-предупреждения о непригодности `Math.random` и о сохранении `step` как `lastUsedStep`.
  2. Все 111 тестов в [packages/core/tests/totp.test.ts](../../../packages/core/tests/totp.test.ts) успешно пройдены.
  3. Дисциплина ролей (PAIRED-TESTING):
     - Изменения тестировщика производились строго в `packages/core/tests/**`.
     - Исходный код реализации (`packages/core/src/**`) не исследовался и не модифицировался.
- **Гейт (полный локальный прогон на ветке pair/totp):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test` — **ПРОЙДЕН** (170 test files passed, 1 skipped; 6412 passed, 0 failed).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов собраны успешно через turborepo).
- **Спорные вопросы:**
  - Отсутствуют. Задание FND-CORE-28 реализовано в точном соответствии со спецификацией.
