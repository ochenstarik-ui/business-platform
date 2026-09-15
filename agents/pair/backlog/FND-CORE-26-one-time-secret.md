# FND-CORE-26 — одноразовый секрет: выдать, захешировать, проверить

> **В очереди.** Выдаётся полосе pair-1 после приёмки FND-CORE-25;
> при переносе в `agents/pair/coder-inbox/` эту шапку снять.
>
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
