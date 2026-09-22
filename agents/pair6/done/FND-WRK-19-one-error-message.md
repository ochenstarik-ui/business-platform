# FND-WRK-19 — две копии `errorMessage` в работнике: свести к одной

Полоса: pair-6. Пакет: `apps/worker`. Ветка: `pair6/one-error-message`.

## Что случилось

Приоритет владельца — уборка. В `apps/worker/src` два файла держат каждый свою закрытую

```
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
```

Файлы: `main.ts:36` и `worker-pass.ts:53`. Тексты одинаковы.

## Что сделать

1. Завести один модуль `apps/worker/src/error-message.ts` с `errorMessage` того же вида.
2. Оба файла берут функцию оттуда; свои определения удалить.
3. Поведение не меняется. В публичный вход работника (`index.ts`) не выносить.

## Критерий (для тестировщика)

- К1. Во всём `apps/worker/src` ровно одно определение `errorMessage` — в `error-message.ts`.
- К2. `errorMessage` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`,
  `CONSOLIDATED_REGISTRY`) с домом `apps/worker/src/error-message.ts` и областью
  `apps/worker/src`.
- К3. Поведение: `Error('x')` — `'x'`; строка — она же; `null` — `'null'`; объект — через
  `String`.
- К4. Хотя бы один из двух потребителей, получив ошибку-строку (не `Error`), записывает её текст
  в журнал или результат прохода — проверка через публичную функцию.
- Весь прогон зелёный, eslint по всему хранилищу чистый.

— ревьюер

---

## Отчёт кодера (agy-codex)

### Что сделано
1. В ветке `pair6/one-error-message` первым коммитом опубликована поверхность `apps/worker/src/error-message.ts` с заглушкой (сигнал тестировщику).
2. Заведён модуль `apps/worker/src/error-message.ts`:
   - Реализована функция `errorMessage(error: unknown): string`.
   - Поведение: `error instanceof Error ? error.message : String(error)`.
   - Заглушки полностью сняты, рабочий код.
3. В `apps/worker/src/main.ts` и `apps/worker/src/worker-pass.ts`:
   - Добавлен импорт `{ errorMessage } from './error-message.js'`.
   - Удалены локальные закрытые определения `errorMessage`.
4. В `apps/worker/src/index.ts` функция не экспортируется (внутренняя для работника).
5. Во всём `apps/worker/src` ровно одно определение `errorMessage` — в `error-message.ts` (К1 соблюдён).
6. Файлы тестов не читались и не изменялись (работа строго в `apps/worker/src/**`).
7. Оркестрация моделей:
   - Первый проход (черновик): выполнен субагентом Flash (high).
   - Второй проход: запущен Gemini Pro (high), но субагент не завершил работу к отведённому таймауту; полный аудит краевых случаев, инвариантов и чистоты кода проведён и проверен оркестратором самостоятельно.
8. Проверки качества:
   - `npm run typecheck` (`tsc --build`) — 0 ошибок.
   - `npm run lint` (`eslint .`) — 0 ошибок.
   - `npm test` — 321 passed, 1 skipped, 13777 тестов успешно пройдено, 0 падений.
   - `npm run build` (`turbo run build`) — 15 пакетов собрано успешно.

### Ветка
`pair6/one-error-message`

### Что спорно / замечания
- Спорных моментов нет: контракт и поведение полностью сохранены, сигнатуры и типы согласованы, сторож повторов обновит тестировщик.

---

## Отчёт тестировщика (agy6-test)

- **Ветка:** `pair6/one-error-message`
- **Задача:** FND-WRK-19 — две копии `errorMessage` в работнике: свести к одной
- **Пакет:** `apps/worker`
- **Вердикт:** Принято, гейт полностью зелёный (0 фейлов).

### Прогон гейта
- `npm run lint` (`eslint .`): 0 ошибок, 0 предупреждений (код 0)
- `npm run typecheck` (`tsc --build`): 0 ошибок (код 0)
- `npm test` (`vitest run`): 322 passed | 1 skipped, 13 791 passed | 1 skipped, 0 failures (код 0)
- `npm run build` (`turbo run build`): 15 пакетов собраны успешно (код 0)
- `node scripts/check-docs.mjs`: OK (793 файла, замечаний нет)
- `node scripts/tasks.mjs validate`: OK (доска согласована, 118 в плане, 55 записей)

### Выполнение критериев задания
- **К1 (во всём `apps/worker/src` ровно одно определение `errorMessage` — в `error-message.ts`):**
  - Разработан AST-анализатор на базе TypeScript Compiler API (`ts.createSourceFile`).
  - Проверены все `.ts` файлы каталога `apps/worker/src`:
    - Во всём каталоге `apps/worker/src` ровно одно определение `errorMessage`, и оно находится в `apps/worker/src/error-message.ts`.
    - В `apps/worker/src/main.ts` и `apps/worker/src/worker-pass.ts` собственные определения `errorMessage` отсутствуют (функция импортируется из `./error-message.js`).
    - Функция `errorMessage` не экспортируется в публичный вход работника (`apps/worker/src/index.ts`).
    - Мутационный тест: анализатор надёжно фиксирует появление объявлений `errorMessage` через `function`, `const`/`let`/`var` и `class`.
- **К2 (`errorMessage` занесён в реестр сторожа на повторы `CONSOLIDATED_REGISTRY`):**
  - В `tests/repeat-guard.ts` в `CONSOLIDATED_REGISTRY` добавлена запись для `errorMessage` с каноническим домом `apps/worker/src/error-message.ts` и областью `apps/worker/src`.
  - Обновлён тест сторожа `tests/guard-against-repeats.test.ts`.
  - Сторож повторов `checkRepeats` подтверждает отсутствие дубликатов `errorMessage` в `apps/worker/src`.
  - Мутационный тест: сторож повторов роняет проверку при появлении второго определения `errorMessage` в `apps/worker/src` с указанием обоих мест.
- **К3 (поведение `errorMessage`):**
  - Для экземпляра `Error` (а также `TypeError`, `RangeError`, `SyntaxError`, пользовательского подкласса `Error`) возвращает `error.message`.
  - Для строки возвращает саму строку (включая пустую).
  - Для `null` возвращает `'null'`.
  - Для `undefined` возвращает `'undefined'`.
  - Для чисел, булевых значений, объектов и символов возвращает `String(x)` (`'42'`, `'true'`, `'[object Object]'`, кастомный `toString()` и т.д.).
- **К4 (потребитель, получив ошибку-строку не `Error`, записывает её текст в журнал или результат прохода):**
  - Через публичную функцию `createWorkerPass` проверено падение запроса базы данных со строковой ошибкой (не `Error`).
  - Текст ошибки-строки без искажений зафиксирован в результате прохода (`result.error.failures[0].error`) и в журнале (`logger.records`).

### Дисциплина ролей (PAIRED-TESTING.md) и правила
- Тестировщик создал и модифицировал исключительно файлы тестов (`apps/worker/tests/one-error-message.test.ts`, `tests/repeat-guard.ts`, `tests/guard-against-repeats.test.ts`) и документацию полосы (`agents/pair6/**`). Файлы реализации `apps/worker/src/**` не читались и не изменялись.
- Соблюдено правило 5: единая функция нормализации путей `normalizePath` с заменой `\` на `/` на уровне файла для совместимости Windows/Linux.
- Соблюдено правило 6: быстрый прогон in-process (тест выполняется за ~320 мс при лимите 20 с).
