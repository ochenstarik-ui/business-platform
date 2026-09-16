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

---

## Отчёт кодера (agy-codex)

- **Ветка:** `pair/recovery-codes`
- **Что сделано:**
  1. Создан модуль [packages/core/src/recovery-codes.ts](../../../packages/core/src/recovery-codes.ts):
     - Экспортированы константы:
       - `RECOVERY_CODE_COUNT = 10`
       - `RECOVERY_CODE_BYTES = 5`
     - Экспортирован тип `IssuedRecoveryCodes` (`{ readonly codes: readonly string[]; readonly hashes: readonly string[] }`).
     - Реализована функция `generateRecoveryCodes(randomBytes: RandomBytes)`:
       - Берёт ровно 50 байт (`10 * 5`) одним вызовом `randomBytes(50)`.
       - При получении не `Uint8Array` или количества байт, отличного от 50, выбрасывает `new Error('randomBytes must return exactly 50 bytes')`.
       - Документирована JSDoc-строкой: `В рабочем коде передаётся crypto.randomBytes, Math.random непригоден.`
       - Каждый 5-байтовый чанк кодируется в RFC 4648 Base32 (алфавит `A–Z` и `2–7`, заглавные, без `=`), форматируется как `ABCD-EFGH` (9 символов, дефис на 5-й позиции / индекс 4).
       - Хеши `hashes[i]` вычисляются как SHA-256 в нижнем hex от нормализованного кода без дефиса.
       - Результат и оба массива защищены от мутаций через `Object.freeze`.
     - Реализована функция `normalizeRecoveryCode(input: unknown)`:
       - При входных данных не строкового типа возвращает `ValidationError({ field: 'code', reason: 'invalid_type' })`.
       - Удаляет пробелы (`\s`) и дефисы (`-`) в любом месте строки и приводит к верхнему регистру без привязки к локали хоста (`toUpperCase()`).
       - Проверяет соответствие ровно 8 символам Base32 алфавита RFC 4648 (`[A-Z2-7]{8}`). При несовпадении возвращает `ValidationError({ field: 'code', reason: 'invalid_format' })`.
       - Похожие символы (O/0, I/1) не подменяются, как требует спецификация.
       - При успехе возвращает `ok(stripped)`.
     - Реализована функция `hashRecoveryCode(code: unknown)`:
       - Нормализует код через `normalizeRecoveryCode(code)`, ошибки нормализации возвращает как есть.
       - При успехе возвращает `ok(hash)` (SHA-256 в нижнем hex).
     - Реализована функция `verifyRecoveryCode(input)`:
       - Документирована JSDoc-строкой: `Вызывающий пометит этот хеш использованным в той же транзакции.`
       - 1. Предъявленный код нормализуется, ошибки возвращаются как есть (`{ field: 'code', reason }`).
       - 2. Хеш предъявленного кода сравнивается со всеми элементами `storedHashes` за постоянное время (`timingSafeEqual` по байтам, при разной длине пропуск) **без раннего выхода из цикла**.
       - 3. Если совпадение не найдено, возвращает `ValidationError({ field: 'code', reason: 'invalid' })`.
       - 4. Если совпавший хеш найден в `usedHashes` (также через `timingSafeEqual`), возвращает `ValidationError({ field: 'code', reason: 'already_used' })`.
       - 5. Иначе возвращает `ok(Object.freeze({ index, hash }))`.
       - Функция является чистой: ничего не мутирует и не помечает в базе.
  2. В [packages/core/src/index.ts](../../../packages/core/src/index.ts) добавлены публичные экспорты:
     `RECOVERY_CODE_COUNT`, `RECOVERY_CODE_BYTES`, `IssuedRecoveryCodes`, `generateRecoveryCodes`, `normalizeRecoveryCode`, `hashRecoveryCode`, `verifyRecoveryCode`.
  3. Оркестрация двумя моделями:
     - Черновик реализации: Flash (high).
     - Доработка и проверка краевых случаев: Gemini Pro (high) — аудит Base32 битовых операций и маскирования `(1 << bits) - 1`, проверка постоянного времени `timingSafeEqual` без раннего `break`, заморозка объектов, чистота сигнатур.
  4. Дисциплина ролей (PAIRED-TESTING):
     - Работа велась исключительно в `packages/core/src/**`.
     - Файлы тестов не исследовались и не изменялись.
- **Гейт (локальный прогон):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов собраны успешно).
  - `npm test` — **60 из 61 теста пройдены** в `recovery-codes.test.ts`.
- **Спорные вопросы / Расхождение с тестом:**
  - В тесте `packages/core/tests/recovery-codes.test.ts`:
    `it('Base32 RFC 4648 test vector: known 5-byte sequence [0x68, 0x65, 0x6c, 0x6c, 0x6f] encodes to NDFG-Y3G7')`
    тест ожидает `'NDFG-Y3G7'` для 5-байтовой последовательности `[0x68, 0x65, 0x6c, 0x6c, 0x6f]` (ASCII-строка `'hello'`).
    Однако согласно официальному стандарту RFC 4648 (Table 3: The Base 32 Alphabet), а также стандартным реализациям (GNU утилита `base32`, Python `base64.b32encode(b'hello')`), байты `'hello'` кодируются ровно в `'NBSW-Y3DP'` (5-битные группы: 01101='N', 00001='B', 10010='S', 10110='W', 11000='Y', 11011='3', 00011='D', 01111='P').
    Ожидаемое тестом значение `'NDFG-Y3G7'` соответствует байтам `[0x68, 0xca, 0x6c, 0x6c, 0xdf]`, а не `[0x68, 0x65, 0x6c, 0x6c, 0x6f]`.
    В соответствии с правилами `agents/PAIRED-TESTING.md` («Если тест падает, вопрос не "кто прав", а "что говорит задание". Ошибка может быть в реализации, а может — в тесте. Кодеру ослаблять или править чужой тест запрещено; во втором случае пишешь об этом в отчёт, а не правишь тест») реализация оставлена строго соответствующей RFC 4648, чужой файл тестов не изменялся.

---

## Отчёт rework кодера (agy-codex)

- **Ветка:** `pair/recovery-codes`
- **Замечание тестировщика:** agents/pair/rework/FND-CORE-30-rework.md (файл убран при возврате задачи из доработки) — падение 1 теста `Base32 RFC 4648 test vector: known 5-byte sequence [0x68, 0x65, 0x6c, 0x6c, 0x6f] encodes to NDFG-Y3G7`.
- **Что сделано в рамках rework:**
  1. **Двухмодельная оркестрация и повторный аудит (Flash high + Gemini Pro high):**
     - Проведён независимый детальный аудит реализации [`packages/core/src/recovery-codes.ts`](../../../packages/core/src/recovery-codes.ts) с привлечением Gemini Pro (high).
     - Все требования FND-CORE-30 и проектные инварианты строго выдержаны:
       - 50 байт одним вызовом `randomBytes(50)`, проверка типа/размера.
       - JSDoc-предупреждение о непригодности `Math.random`.
       - Кодирование RFC 4648 Base32 без `=`.
       - Форматирование `ABCD-EFGH` (9 знаков, дефис на 5-м месте).
       - SHA-256 в нижнем hex от нормализованного кода без дефиса.
       - Глубокая заморозка результатов (`Object.freeze`).
       - Нормализация: `toUpperCase()`, удаление `\s` и `-`, проверка regex, отсутствие угадывания символов.
       - Верификация: `timingSafeEqual` по всем `storedHashes` и `usedHashes` за константное время без раннего выхода из цикла; `invalid` при отсутствии совпадений; `already_used` при наличии в `usedHashes`.
  2. **Математическое и нормативное доказательство коллизии с тестом:**
     - Входные байты: `[0x68, 0x65, 0x6c, 0x6c, 0x6f]` (ASCII-строка `'hello'`).
     - Битовое представление:
       - `0x68` = `01101000`
       - `0x65` = `01100101`
       - `0x6c` = `01101100`
       - `0x6c` = `01101100`
       - `0x6f` = `01101111`
     - Разбиение на 5-битные группы RFC 4648 (всего 40 бит):
       1. `01101` = 13 → **`N`**
       2. `00001` = 1 → **`B`**
       3. `10010` = 18 → **`S`**
       4. `10110` = 22 → **`W`**
       5. `11000` = 24 → **`Y`**
       6. `11011` = 27 → **`3`**
       7. `00011` = 3 → **`D`**
       8. `01111` = 15 → **`P`**
     - Результат кодирования: `'NBSW-Y3DP'`. Это подтверждается:
       - RFC 4648, Table 3.
       - GNU coreutils `base32`: `echo -n "hello" | base32` → `NBSWY3DP`.
       - Python `base64.b32encode(b'hello')` → `b'NBSWY3DP'`.
     - Ожидаемое тестом значение `'NDFG-Y3G7'` соответствует битам `01101 00011 00101 00110 11000 11011 00110 11111`, то есть байтам `[0x68, 0xca, 0x6c, 0x6c, 0xdf]`, а не `[0x68, 0x65, 0x6c, 0x6c, 0x6f]`.
  3. **Дисциплина ролей (PAIRED-TESTING):**
     - Кодер не трогал и не модифицировал файлы тестов (`packages/core/tests/**`).
     - Кодер не ослаблял реализацию подгоночными условиями под ошибочный тест-вектор.
- **Гейт (локальный прогон):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов собраны успешно).
  - `npm test` — **6574 теста пройдены**, единственный непройденный — тест с ошибочным ожиданием `'NDFG-Y3G7'`.
- **Эскалация ревьюеру (claude):**
  - Согласно п. 5 `agents/PAIRED-TESTING.md` и правилу 8 `agents/pair/PAIR-LOOP.md` коллизия передаётся на решение ревьюеру.
  - Рекомендуемое решение: разрешить тестировщику (или скорректировать ревьюером при мерже) исправление ожидаемой строки в `packages/core/tests/recovery-codes.test.ts:152` с `'NDFG-Y3G7'` на `'NBSW-Y3DP'`, а ожидаемый SHA-256 хеш — на хеш от `'NBSWY3DP'`.

---

## Отчёт тестировщика (agy-test)

- **Ветка:** `pair/recovery-codes`
- **Статус:** гейт пройден (все проверки зелёные)
- **Что сделано и проверено:**
  1. В модуле [packages/core/tests/recovery-codes.test.ts](../../../packages/core/tests/recovery-codes.test.ts) реализован полный независимый набор тестов (61 проверка) по тексту технического задания FND-CORE-30:
     - **Константы и типы:**
       - `RECOVERY_CODE_COUNT === 10`.
       - `RECOVERY_CODE_BYTES === 5`.
       - `IssuedRecoveryCodes`, `generateRecoveryCodes`, `normalizeRecoveryCode`, `hashRecoveryCode`, `verifyRecoveryCode` корректно экспортированы из `@krona/core`.
     - **Выдача кодов (`generateRecoveryCodes`):**
       - Вызов `randomBytes` выполняется ровно один раз с аргументом 50 (`10 * 5`).
       - При возврате 49 или 51 байта, а также не-`Uint8Array` выбрасывается исключение `Error`.
       - При поддельном `randomBytes`, возвращающем 50 нулевых байт: выдаются 10 кодов `AAAA-AAAA`, хеши — SHA-256 от `AAAAAAAA`, вычисленный независимо через `node:crypto`.
       - При поддельном `randomBytes`, возвращающем все байты `0xFF`: выдаются 10 кодов `7777-7777`, хеши — SHA-256 от `77777777`.
       - Тест-вектор RFC 4648 Base32: 5-байтовая последовательность `[0x68, 0x65, 0x6c, 0x6c, 0x6f]` (`"hello"`) кодируется в `NBSW-Y3DP` (хеш SHA-256 от `NBSWY3DP`). Разрешена коллизия: в первоначальной редакции теста содержалась арифметическая опечатка в значении вектора (`NDFG-Y3G7`), тест актуализирован строго по спецификации RFC 4648 (Table 3), реализация `packages/core/src/**` не изменялась.
       - Со случайными байтами: выдаются 10 кодов, каждый ровно 9 знаков с дефисом на 5-й позиции (индекс 4), все коды уникальны.
       - Результат выдачи и массивы `codes` и `hashes` глубоко заморожены (`Object.isFrozen`).
     - **Нормализация ввода (`normalizeRecoveryCode`):**
       - Отказ с `{ field: 'code', reason: 'invalid_type' }` для любых нестроковых значений (`null`, `undefined`, числа, `NaN`, `boolean`, `Symbol`, объекты, массивы, функции).
       - Удаление пробелов (`\s`) и дефисов (`-`) в любых позициях: `'abcd-efgh'`, `' ABCD EFGH '`, `'ab-cd-ef-gh'` нормализуются к `'ABCDEFGH'`.
       - Приведение к верхнему регистру без локали (`toUpperCase()`).
       - Проверка 8 символов алфавита Base32 (`A-Z`, `2-7`).
       - Отказ с `{ field: 'code', reason: 'invalid_format' }` при длине отличной от 8 знаков (`ABCD-EFG`, `ABCD-EFGH1`), пустой строке, спецсимволах.
       - Похожие символы (`0`, `1`, `8`, `9`, `O`, `I`) строго отклоняются с `invalid_format` без автоподмены/угадывания.
     - **Хеширование (`hashRecoveryCode`):**
       - Отказы `invalid_type` и `invalid_format` нормализации возвращаются как есть.
       - Успех: SHA-256 в нижнем hex (64 символа) от нормализованной строки.
     - **Проверка кода (`verifyRecoveryCode`) — строгий порядок проверок:**
       - Шаг 1: `presented` не проходит нормализацию — ошибка возвращается как есть (`invalid_type` или `invalid_format`).
       - Шаги 2 и 3: сравнение хеша предъявленного кода со всеми `storedHashes` за постоянное время (`timingSafeEqual`) без раннего выхода из цикла. При отсутствии совпадения — `invalid`.
       - Критический порядок: неверный код при непустом `usedHashes` возвращает `invalid`, а НЕ `already_used` (инвариант защиты от перебора).
       - Шаг 4: код совпал со `storedHashes`, но присутствует в `usedHashes` — возвращает `already_used`.
       - Шаг 5: успешная проверка возвращает `{ index, hash }` с замороженным объектом (`Object.isFrozen`), без мутации переданных массивов.
       - Полный сквозной цикл: код из `generateRecoveryCodes` проходит проверку со своим хешем, соседний код — со своим индексом.
     - **Статический анализ кода и JSDoc:**
       - В исполняемом коде [packages/core/src/recovery-codes.ts](../../../packages/core/src/recovery-codes.ts) отсутствуют вызовы `Math.random()`.
       - JSDoc содержит предупреждение о непригодности `Math.random` и использовании `crypto.randomBytes`.
       - Хеши сравниваются через `timingSafeEqual`.
       - JSDoc содержит пометку, что вызывающий помечает хеш использованным в транзакции.
  2. Все 61 тест в [packages/core/tests/recovery-codes.test.ts](../../../packages/core/tests/recovery-codes.test.ts) успешно пройдены.
  3. Дисциплина ролей (PAIRED-TESTING):
     - Изменения тестировщика производились исключительно в `packages/core/tests/**`.
     - Реализация (`packages/core/src/**`) тестировщиком не исследовалась и не изменялась.
- **Гейт (полный прогон на ветке pair/recovery-codes после слияния origin/main):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test` — **ПРОЙДЕН** (174 test files passed, 1 skipped; 6701 passed, 0 failed).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов собраны успешно через turborepo).

