# FND-CORE-26 — одноразовый секрет: выдать, захешировать, проверить

> Полоса `pair` (это pair-1; каталог `agents/pair/`, без цифры).
> Пакет `packages/core`. Ветка: `pair/one-time-secret`.
> Кодер — только `packages/core/src/**`, тестировщик — только `packages/core/tests/**`.

## Зачем

Владелец решил 2026-09-15: **восстановление пароля делается сразу**, в первой же версии
входа, а не потом. Восстановление держится на одноразовой ссылке из письма: человеку
уходит случайный секрет, в базе лежит только его хеш, секрет срабатывает один раз
и недолго.

Тот же приём понадобится ещё дважды, и все три раза он должен быть одинаковым:

- **сброс пароля** — ссылка из письма;
- **шаг второго фактора** — ревью замысла входа (Fable) прямо требует серверную
  одноразовую запись с непрозрачным секретом, а не подписанный токен, иначе, зная пароль,
  можно без ограничений перебирать код;
- **вход по одноразовой ссылке** — описан в нормативном `docs/09-SECURITY-ARCHITECTURE.md`.

Проверено поиском: сброса пароля в коде нет вовсе; общего модуля секретов в `packages/core`
нет. Подходящий приём есть, но он закрыт внутри `apps/api/src/session.ts` для refresh-токенов:
32 случайных байта в `base64url`, в базе — SHA-256 в hex (`refresh_token_hash CHAR(64)`),
сравнение за постоянное время. **Формат берём ровно тот же**, чтобы все одноразовые секреты
платформы были одинаковыми. `session.ts` в этой задаче не трогать.

## Что сделать

Новый файл `packages/core/src/one-time-secret.ts`, экспорт из `packages/core/src/index.ts`.

```
export const ONE_TIME_SECRET_BYTES = 32;

export type RandomBytes = (size: number) => Uint8Array;

export type IssuedOneTimeSecret = {
  /** Отдаётся человеку (в ссылке) и больше нигде не хранится. */
  readonly secret: string;
  /** Пишется в базу. */
  readonly secretHash: string;
};

export function issueOneTimeSecret(randomBytes: RandomBytes): IssuedOneTimeSecret;

export function hashOneTimeSecret(secret: unknown): Result<string, ValidationError>;

export function verifyOneTimeSecret(input: {
  readonly presented: unknown;
  readonly storedHash: string;
  readonly expiresAt: Date;
  readonly consumedAt: Date | null;
  readonly now: Date;
}): Result<void, ValidationError>;
```

### `issueOneTimeSecret`

- Берёт ровно `ONE_TIME_SECRET_BYTES` байт из переданного `randomBytes` — **один вызов**.
  Источник случайности приходит снаружи, чтобы функцию можно было проверить; в рабочем
  коде вызывающий передаст `crypto.randomBytes`. Одной строкой в JSDoc: `Math.random`
  для этого непригоден.
- `secret` — эти байты в `base64url` без `=`: 43 знака.
- `secretHash` — SHA-256 от **строки** `secret` в UTF-8, в нижнем hex: 64 знака. Это тот же
  формат, что `refresh_token_hash` в `session.ts`.
- Если `randomBytes` вернул не 32 байта — бросить `Error`: это ошибка программиста,
  а не пользовательский ввод.

### `hashOneTimeSecret(secret)`

Отказы — `{ field: 'secret', reason }`:
1. Не строка — `invalid_type`.
2. Не ровно 43 знака из алфавита `base64url` (`A-Z a-z 0-9 - _`) — `invalid_format`.
   Пробелы по краям **не обрезать**: секрет копируется из ссылки целиком, и лишний знак —
   это другой секрет.

Успех — тот же hex, что выдаёт `issueOneTimeSecret`.

### `verifyOneTimeSecret` — порядок важен

Отказы — `{ field: 'secret', reason }`, строго в таком порядке:

1. `presented` не проходит `hashOneTimeSecret` — её отказ как есть.
2. Хеш не совпадает с `storedHash` — `invalid`. Сравнение **за постоянное время**
   (`timingSafeEqual` по байтам); при разной длине — сразу `invalid`, без сравнения.
3. `consumedAt` не `null` — `already_used`.
4. `now` не раньше `expiresAt` (то есть `now >= expiresAt`) — `expired`.

**Почему совпадение проверяется раньше срока и одноразовости.** Сообщить «ссылка
просрочена» или «уже использована» можно только тому, кто предъявил **верный** секрет.
Иначе по разным ответам на подобранные значения можно узнавать, какие секреты
существовали. Поэтому на неверный секрет ответ всегда один — `invalid`.

Функция ничего не пишет и не помечает секрет использованным: это делает вызывающий
в той же транзакции, где проверил. Одной строкой в JSDoc.

## Чего не делать

- `apps/api/src/session.ts` и refresh-токены не трогать.
- Срок жизни (сколько живёт ссылка сброса, код 2FA и т. п.) сюда не зашивать: `expiresAt`
  считает вызывающий, у каждого назначения свой срок.
- Базу, письма, HTTP — не трогать.

## Тестировщику

Проверки по тексту задачи, не подглядывая в реализацию. Закрепить:

- с поддельным `randomBytes`, возвращающим 32 нулевых байта: `secret` —
  `'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'` (43 знака), `secretHash` — SHA-256 от этой строки,
  посчитанный в проверке через `node:crypto` независимо;
- `randomBytes` вызывается ровно один раз с аргументом `32`; при возврате 31 байта — исключение;
- `hashOneTimeSecret`: 42 и 44 знака, знак `+`, `/`, `=`, пробел по краю — `invalid_format`;
- **главная проверка порядка**: неверный секрет при `consumedAt` не `null` и просроченном
  сроке — всё равно `invalid`, а не `already_used` и не `expired`;
- верный секрет: использованный — `already_used`; использованный **и** просроченный —
  `already_used` (одноразовость раньше срока); только просроченный — `expired`;
- граница срока: `now` на 1 мс раньше `expiresAt` — успех, ровно `expiresAt` — `expired`;
- секрет, выданный `issueOneTimeSecret`, проходит `verifyOneTimeSecret` со своим хешем.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта
(`../../../packages/core/...`).

---

## Отчёт кодера (agy-codex)

- **Ветка:** `pair/one-time-secret`
- **Что сделано:**
  1. Создан модуль [packages/core/src/one-time-secret.ts](../../../packages/core/src/one-time-secret.ts):
     - Экспортирована константа `ONE_TIME_SECRET_BYTES = 32`.
     - Экспортированы типы `RandomBytes = (size: number) => Uint8Array` и `IssuedOneTimeSecret = { readonly secret: string; readonly secretHash: string; }`.
     - Реализована функция `issueOneTimeSecret(randomBytes: RandomBytes): IssuedOneTimeSecret`:
       - Вызывает `randomBytes` ровно один раз с аргументом `32`.
       - Строго валидирует результат: если возвращён не `Uint8Array` или его длина не равна 32 байтам, выбрасывает `Error('randomBytes must return exactly 32 bytes')`.
       - Кодирует байты в `base64url` без символов выравнивания `=` (ровно 43 символа).
       - Вычисляет SHA-256 хеш от UTF-8 строки секрета в нижнем hex-регистре (64 символа).
       - В JSDoc зафиксировано требование: вызывающий в рабочем коде передаёт `crypto.randomBytes` (`Math.random` непригоден).
     - Реализована функция `hashOneTimeSecret(secret: unknown): Result<string, ValidationError>`:
       - Отказ 1: если входное значение не строка — возвращает `ValidationError({ field: 'secret', reason: 'invalid_type' })`.
       - Отказ 2: если строка не состоит ровно из 43 символов алфавита `base64url` (`^[A-Za-z0-9_-]{43}$`) — возвращает `ValidationError({ field: 'secret', reason: 'invalid_format' })`. Пробелы по краям не обрезаются.
       - Успех: возвращает SHA-256 в нижнем hex (64 символа) в `ok(secretHash)`.
     - Реализована функция `verifyOneTimeSecret(input: { presented: unknown; storedHash: string; expiresAt: Date; consumedAt: Date | null; now: Date; }): Result<void, ValidationError>` с соблюдением строгого порядка проверок:
       1) Валидация `presented` через `hashOneTimeSecret`: при ошибке возвращается её отказ как есть (`invalid_type` или `invalid_format`).
       2) Сравнение хеша с `storedHash`: если `storedHash` не строка или длины буферов в байтах не равны, сразу возвращается `ValidationError({ field: 'secret', reason: 'invalid' })` без вызова `timingSafeEqual`. При совпадении длины выполняется сравнение за постоянное время через `timingSafeEqual(computedBuf, storedBuf)`. При несовпадении — отказ `invalid`.
       3) Проверка одноразовости: если `consumedAt !== null`, возвращается `ValidationError({ field: 'secret', reason: 'already_used' })`.
       4) Проверка срока: если `now.getTime() >= expiresAt.getTime()`, возвращается `ValidationError({ field: 'secret', reason: 'expired' })`.
       5) При успехе возвращается `ok(undefined)`.
       - В JSDoc зафиксировано: функция ничего не пишет и не помечает секрет использованным, это обязанность вызывающего в той же транзакции.
  2. В [packages/core/src/index.ts](../../../packages/core/src/index.ts) добавлены публичные экспорты: `ONE_TIME_SECRET_BYTES`, `RandomBytes`, `IssuedOneTimeSecret`, `issueOneTimeSecret`, `hashOneTimeSecret`, `verifyOneTimeSecret`.
  3. Оркестрация двумя моделями:
     - Черновик реализации: Flash (high).
     - Доработка и верификация краевых случаев: Gemini Pro (high) — проверены константное время сравнения, безопасная обработка несовпадения длин до вызова `timingSafeEqual`, строгое соблюдение порядка отказов (неверный секрет всегда даёт `invalid`, даже если просрочен или уже использован), отсутствие пробельного тримминга в base64url, JSDoc-требования.
  4. Дисциплина ролей (PAIRED-TESTING):
     - Изменения производились строго в `packages/core/src/**`.
     - Файлы тестов не исследовались и не изменялись.
- **Гейт (локальный прогон):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test` — **ПРОЙДЕН** (169 test files, 6242 passed, 0 failed).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов собраны успешно через turborepo).
- **Спорные вопросы:**
  - Отсутствуют. Все требования спецификации FND-CORE-26 выполнены в точности.

---

## Отчёт тестировщика (agy-test)

- **Ветка:** `pair/one-time-secret`
- **Что сделано и проверено:**
  1. В модуле [packages/core/tests/one-time-secret.test.ts](../../../packages/core/tests/one-time-secret.test.ts) реализован исчерпывающий набор тестов (59 проверок), написанный строго по тексту спецификации FND-CORE-26 без подглядывания в код реализации:
     - **Константы и экспорты:**
       - Константа `ONE_TIME_SECRET_BYTES === 32`.
       - Экспортированы функции `issueOneTimeSecret`, `hashOneTimeSecret`, `verifyOneTimeSecret`.
     - **Функция `issueOneTimeSecret`:**
       - Вызывает переданную функцию `randomBytes` ровно один раз с аргументом `32` (`ONE_TIME_SECRET_BYTES`).
       - Выбрасывает `Error` (ошибка программиста), если `randomBytes` возвращает не 32 байта (проверено на 0, 31, 33 байтах).
       - Выдает детерминированный вектор для 32 нулевых байтов: `secret` ровно `'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'` (43 символа), `secretHash` равен SHA-256 от этой строки в UTF-8 в нижнем hex (64 символа), независимо вычисленному через `node:crypto`.
       - Кодирует в `base64url` без символов выравнивания `=` (`/^[A-Za-z0-9_-]{43}$/`).
       - Вычисляет `secretHash` строго от строки `secret`, а не от исходных сырых байтов.
       - Не вызывает `Math.random` при генерации.
     - **Функция `hashOneTimeSecret`:**
       - Успешно вычисляет 64-символьный SHA-256 hex хеш для валидных 43-символьных строк `base64url` (включая символы `-` и `_`).
       - Совпадает по значению с хешем, выдаваемым `issueOneTimeSecret`.
       - Отказ 1 (`invalid_type`): отклоняет любые не-строковые типы (`null`, `undefined`, числа, `NaN`, `boolean`, объекты, массивы, `Uint8Array`, `Buffer`, `Symbol`, функции, `BigInt`).
       - Отказ 2 (`invalid_format`): отклоняет строки длиной не 43 символа (пустая строка, 1, 42, 44, 64 символа); стандартные символы base64 `+`, `/`, `=`; пробелы по краям (не обрезаются) и внутри; спецсимволы, пунктуацию и не-ASCII/кириллицу.
     - **Функция `verifyOneTimeSecret` (строгий порядок проверок):**
       - Успех: при совпадении с `storedHash`, `consumedAt === null` и `now < expiresAt` возвращает `ok(undefined)`.
       - Проверка 1 (валидация `presented`): отказ `hashOneTimeSecret` возвращается как есть (`invalid_type` или `invalid_format`), даже если секрет уже использован (`consumedAt !== null`), просрочен (`now >= expiresAt`) и хеш не совпадает.
       - Проверка 2 (главная проверка порядка): неверный секрет при не-null `consumedAt` и просроченном сроке возвращает `invalid`, а не `already_used` и не `expired`.
       - Проверка 2: при несовпадении длины `storedHash` с 64 символами возвращает `invalid` сразу и безопасно (без исключения `RangeError`). При несовпадающем значении хеша — `invalid`.
       - Проверка 3 (одноразовость раньше срока): верный секрет при `consumedAt !== null` и `now >= expiresAt` возвращает `already_used`, а не `expired`.
       - Проверка 4 (граница срока): `now` ровно в `expiresAt` возвращает `expired`; `now` на 1 мс позже `expiresAt` — `expired`; `now` на 1 мс раньше `expiresAt` — успех.
       - Сквозной тест: секрет, сгенерированный `issueOneTimeSecret`, успешно валидируется `verifyOneTimeSecret` со своим `secretHash`.
     - **Статический анализ файла реализации:**
       - В исполняемом коде [packages/core/src/one-time-secret.ts](../../../packages/core/src/one-time-secret.ts) отсутствуют вызовы `Math.random(...)`.
       - В JSDoc присутствуют обязательные предупреждения о непригодности `Math.random`.
  2. Все 59 тестов в [packages/core/tests/one-time-secret.test.ts](../../../packages/core/tests/one-time-secret.test.ts) успешно пройдены.
  3. Дисциплина ролей (PAIRED-TESTING):
     - Изменения тестировщика производились строго в `packages/core/tests/**`.
     - Файлы реализации (`packages/core/src/**`) не исследовались и не модифицировались.
- **Гейт (полный локальный прогон на ветке pair/one-time-secret):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test` — **ПРОЙДЕН** (169 test files passed, 1 skipped; 6301 passed, 0 failed).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов собраны успешно через turborepo).
- **Спорные вопросы:**
  - Отсутствуют. Задание FND-CORE-26 реализовано в точном соответствии со спецификацией.
