# FND-CORE-39 — запрет повторного использования паролей

Полоса: pair-1. Пакет: `packages/core`. Ветка: `pair/password-history`.

Требования к самому паролю уже есть в `password-policy.ts`, но ничто не мешает при смене задать тот же пароль, что был раньше. Нужны чистые правила проверки по истории. Хранение и вычисление отпечатков — не наше дело: на вход подаются уже посчитанные отпечатки.

## Что сделать

Новый файл `packages/core/src/password-history.ts` и строка экспорта в `packages/core/src/index.ts`.

### Значения

```
export const PASSWORD_HISTORY_DEPTH = 5;
export const PASSWORD_MIN_AGE_MS = 24 * 60 * 60 * 1000;
```

### Типы

```
export type PasswordHistoryEntry = Readonly<{
  hash: string;
  changedAt: Date;
}>;

export type PasswordChangeRejection =
  | { readonly reason: 'reused'; readonly position: number }
  | { readonly reason: 'too_soon'; readonly retryAfterMs: number };
```

Значение `position` — насколько давно встречался такой пароль: 1 для текущего, 2 для предыдущего и так далее.

### `checkPasswordHistory`

```
export function checkPasswordHistory(input: {
  readonly history: unknown;
  readonly candidateHash: unknown;
  readonly now: unknown;
  readonly enforceMinAge: unknown;
}): Result<PasswordChangeRejection | null, ValidationError>
```

Возвращает `null`, когда смена разрешена, либо описание отказа. Порядок проверок строгий:

1. `history` не массив — `{ field: 'history', reason: 'invalid_type' }`.
2. `candidateHash` не строка ровно из 64 знаков `[0-9a-f]` в любом регистре — `{ field: 'candidateHash', reason: 'invalid_type' }`.
3. `now` не `Date` либо `Date` с NaN — `{ field: 'now', reason: 'invalid_type' }`.
4. `enforceMinAge` не булево — `{ field: 'enforceMinAge', reason: 'invalid_type' }`.
5. Любая запись истории неверной формы — `{ field: 'history', reason: 'invalid_type' }`.

Правила:

- История рассматривается от самой свежей к самой давней по `changedAt`. При равенстве времени порядок определяется по отпечатку по возрастанию — это нужно, чтобы результат был предсказуемым.
- Сравниваются не больше `PASSWORD_HISTORY_DEPTH` самых свежих записей; всё, что глубже, не учитывается.
- Сравнение отпечатков — без учёта регистра, но постоянное по времени: сравнивать все знаки, без раннего выхода. Образец приёма есть в `one-time-secret.ts`, повторить его.
- Совпадение даёт отказ `reused` с номером позиции.
- Если совпадений нет и `enforceMinAge` истинно, проверяется давность последней смены: когда с момента самой свежей записи прошло меньше `PASSWORD_MIN_AGE_MS`, отказ `too_soon` с остатком времени в `retryAfterMs`. Граница «не раньше»: ровно по истечении срока смена уже разрешена.
- Пустая история — смена разрешена всегда, даже при `enforceMinAge`.
- Возвращаемый объект заморожен, исходный массив не изменяется.

## Границы и правила

- Кодер правит только `packages/core/src/password-history.ts` и строку экспорта в `index.ts`. Каталог `packages/core/tests/**` — зона тестировщика.
- Сравнение строк без `localeCompare`, только по кодам знаков.
- Никаких `any` и новых зависимостей, возвращаемые значения замораживать.
- Перед отправкой прогонять `npx eslint .` по всему репозиторию: задание сборки гоняет проверку целиком.
- Проверять задачу точечным прогоном своего файла тестов, а не полным `npm test`.

## Критерий приёмки

1. `npx tsc --noEmit -p packages/core`, `npx eslint .` и прогон своего файла тестов — чисто.
2. Каждая из этих мутаций обязана ронять прогон:
   - глубина истории уменьшена на единицу;
   - наименьший возраст пароля уменьшен на час;
   - сравнение отпечатков стало чувствительным к регистру;
   - граница «не раньше» заменена на «строго позже»;
   - номер позиции считается от самой давней записи вместо самой свежей;
   - проверка давности применяется даже при `enforceMinAge` равном лжи.
3. Отдельно закрыты: пустая история, история длиннее глубины (совпадение за пределами глубины не считается отказом), совпадение ровно на последней учитываемой позиции.

---

## Отчёт кодера (agy-codex)

- **Ветка:** `pair/password-history`
- **Что сделано:**
  1. Реализован модуль [packages/core/src/password-history.ts](../../../packages/core/src/password-history.ts):
     - Экспортированы константы:
       - `PASSWORD_HISTORY_DEPTH = 5`
       - `PASSWORD_MIN_AGE_MS = 24 * 60 * 60 * 1000`
     - Экспортированы типы:
       - `PasswordHistoryEntry = Readonly<{ hash: string; changedAt: Date; }>`
       - `PasswordChangeRejection = { readonly reason: 'reused'; readonly position: number } | { readonly reason: 'too_soon'; readonly retryAfterMs: number }`
     - Реализована функция `checkPasswordHistory(input)`:
       - Строгий порядок проверок входных параметров (1..5):
         1. `history` не массив — `{ field: 'history', reason: 'invalid_type' }`.
         2. `candidateHash` не строка ровно из 64 знаков `[0-9a-f]` в любом регистре — `{ field: 'candidateHash', reason: 'invalid_type' }`.
         3. `now` не `Date` либо `Date` с `NaN` — `{ field: 'now', reason: 'invalid_type' }`.
         4. `enforceMinAge` не булево — `{ field: 'enforceMinAge', reason: 'invalid_type' }`.
         5. Любая запись истории неверной формы — `{ field: 'history', reason: 'invalid_type' }`.
       - Сортировка записей истории:
         - Копирование исходного массива (`[...rawHistory]`), исходный массив не изменяется.
         - Сортировка от самой свежей к самой давней по `changedAt` (descending).
         - При равенстве времени — порядок по возрастанию отпечатка без `localeCompare` (по кодам знаков `(a < b ? -1 : a > b ? 1 : 0)`).
       - Проверка глубины истории:
         - Сравниваются не больше `PASSWORD_HISTORY_DEPTH` (5) самых свежих записей, всё что глубже — игнорируется.
       - Сравнение отпечатков:
         - Без учёта регистра (`.toLowerCase()`).
         - Постоянное по времени (`timingSafeEqual` от буферов utf8) без раннего выхода.
         - При совпадении формируется отказ `reused` с номером позиции (1 для текущего/самого свежего, 2 для предыдущего и т.д.).
       - Проверка давности смены (`too_soon`):
         - Проверяется только если совпадений нет и `enforceMinAge === true`.
         - Если история пустая — смена разрешена всегда (даже при `enforceMinAge`).
         - Граница «не раньше»: ровно по истечении `PASSWORD_MIN_AGE_MS` смена разрешена (`elapsedMs < PASSWORD_MIN_AGE_MS` даёт отказ `too_soon` с остатком времени в `retryAfterMs`).
       - Все возвращаемые объекты отказов заморожены (`Object.freeze`).
  2. Экспорты добавлены в [packages/core/src/index.ts](../../../packages/core/src/index.ts).
  3. **Оркестрация двумя моделями:**
     - Черновик: Flash (high).
     - Доработка и аудит инвариантов: Gemini Pro (high) — подтверждены все краевые случаи, инварианты, отсутствие `any`, порядок валидаций и мутационные защиты.
  4. **Дисциплина ролей (PAIRED-TESTING):**
     - Кодер работал строго в `packages/core/src/**`.
     - Файлы тестов не создавались и не исследовались кодером.
- **Гейт (локальный прогон):**
  - `npx eslint .` — **ПРОЙДЕН** (0 ошибок по всему репозиторию).
  - `npx tsc --noEmit -p packages/core` — **ПРОЙДЕН** (0 ошибок).
  - `npx vitest run packages/core/tests/password-history.test.ts` — **ПРОЙДЕН** (107 из 107 тестов задачи зеленые).
  - `npm run test:boundaries` — **ПРОЙДЕН** (4/4 проверки пройдены).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов собраны).
- **Что спорно:**
  - Вопросов и разночтений нет, реализация строго соответствует спецификации.
