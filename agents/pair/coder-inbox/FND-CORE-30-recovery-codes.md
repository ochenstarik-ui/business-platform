# FND-CORE-30 — коды восстановления второго фактора

> Полоса `pair` (это pair-1; каталог `agents/pair/`, без цифры).
> Пакет `packages/core`. Ветка: `pair/recovery-codes`.
> Кодер — только `packages/core/src/**`, тестировщик — только `packages/core/tests/**`.

## Зачем

Второй фактор готов в ядре: код из приложения (FND-CORE-28) и расчёт, обязателен ли он
сейчас (FND-CORE-29). Осталась дыра, из-за которой второй фактор нельзя включать всерьёз:
**потерянный телефон запирает человека снаружи**. Владелец решил 2026-09-15, что
администратор может сбросить второй фактор пользователю, но если второй фактор у самого
администратора один и телефон потерян, сбрасывать некому.

Стандартный выход — коды восстановления: человек получает список одноразовых кодов при
подключении, хранит их отдельно и вводит вместо кода из приложения. В базе лежат только их
хеши, каждый код срабатывает один раз.

Проверено поиском: `recovery code`, `backup code`, `scratch code` в `packages/*/src`
и `apps/*/src` не встречаются.

## Что сделать

Новый файл `packages/core/src/recovery-codes.ts`, экспорт из `packages/core/src/index.ts`.

```
export const RECOVERY_CODE_COUNT = 10;
export const RECOVERY_CODE_BYTES = 5;

export type IssuedRecoveryCodes = Readonly<{
  /** Показываются человеку один раз: 'ABCD-EFGH'. */
  readonly codes: readonly string[];
  /** Пишутся в базу, в том же порядке. */
  readonly hashes: readonly string[];
}>;

export function generateRecoveryCodes(randomBytes: RandomBytes): IssuedRecoveryCodes;
export function normalizeRecoveryCode(input: unknown): Result<string, ValidationError>;
export function hashRecoveryCode(code: unknown): Result<string, ValidationError>;
export function verifyRecoveryCode(input: {
  readonly presented: unknown;
  readonly storedHashes: readonly string[];
  readonly usedHashes: readonly string[];
}): Result<{ readonly index: number; readonly hash: string }, ValidationError>;
```

`RandomBytes` уже объявлен в `one-time-secret.ts` — переиспользовать, не объявлять второй раз.

### Выдача

- `generateRecoveryCodes` берёт `RECOVERY_CODE_COUNT * RECOVERY_CODE_BYTES` байт **одним**
  вызовом `randomBytes`. Вернул другое количество — `throw new Error`.
  Одной строкой в JSDoc: в рабочем коде передаётся `crypto.randomBytes`, `Math.random` непригоден.
- Каждые 5 байт кодируются в Base32 (RFC 4648, алфавит `A–Z` и `2–7`, заглавные, без `=`) —
  ровно 8 знаков; человеку показывается с дефисом посередине: `ABCD-EFGH`.
- `hashes[i]` — SHA-256 в нижнем hex от **нормализованного** кода (без дефиса), тот же формат,
  что у `one-time-secret.ts`.
- Обе величины заморожены, порядок совпадает.

### Ввод человека

`normalizeRecoveryCode`: не строка — `{ field: 'code', reason: 'invalid_type' }`. Убрать пробелы
и дефисы в любом месте, привести к верхнему регистру **без локали** (`toUpperCase()`).
Не ровно 8 знаков алфавита Base32 — `invalid_format`. Успех — нормализованный код.

Человек переписывает код с бумаги, поэтому пробелы, дефисы и регистр прощаются. Но похожие
знаки (`O` и `0`, `I` и `1`) **не подменять**: алфавит Base32 их не содержит, а угадывание
превратит один код в другой.

`hashRecoveryCode`: нормализует и возвращает SHA-256 в нижнем hex; отказ нормализации — как есть.

### Проверка

`verifyRecoveryCode`, отказы `{ field: 'code', reason }`:

1. `presented` не проходит нормализацию — её отказ как есть.
2. Сравнить хеш предъявленного кода с каждым из `storedHashes` — **за постоянное время**
   (`timingSafeEqual` по байтам, при разной длине сразу мимо) и **без выхода на первом
   совпадении**.
3. Совпадения нет — `invalid`.
4. Совпавший хеш есть в `usedHashes` — `already_used`.
5. Иначе успех: `{ index, hash }` — вызывающий пометит этот хеш использованным в той же
   транзакции. Одной строкой в JSDoc.

Функция ничего не помечает и не удаляет.

## Чего не делать

- Хранение, шифрование, HTTP, экраны — не делать.
- Повторную выдачу и подсчёт остатка не делать: это решает вызывающий.
- Собственную проверку кода из приложения (TOTP) не трогать.

## Тестировщику

Проверки по тексту задачи, не подглядывая в реализацию. Закрепить:

- с поддельным `randomBytes`, возвращающим 50 нулевых байт: 10 кодов, все `AAAA-AAAA`,
  хеши — SHA-256 от `AAAAAAAA`, посчитанный в проверке через `node:crypto` независимо;
- `randomBytes` вызывается ровно один раз с аргументом 50; при 49 байтах — исключение;
- со случайными байтами: 10 кодов, каждый 9 знаков с дефисом на пятом месте, все разные;
- нормализация: `'abcd-efgh'`, `' ABCD EFGH '`, `'ab-cd-ef-gh'` дают `'ABCDEFGH'`;
  `'ABCD-EFG'`, `'ABCD-EFGH1'`, `'ABCD-EFG0'` (нет в алфавите) — `invalid_format`;
- **главное**: код, совпавший с `usedHashes`, — `already_used`; неверный код при непустом
  `usedHashes` — `invalid`, а не `already_used`;
- успех возвращает `index` того самого кода и его хеш;
- `storedHashes` пуст — `invalid`;
- выданный код проходит проверку со своим хешем, соседний код — тоже, но со своим `index`.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта
(`../../../packages/core/...`).
