# FND-WRK-18 — две копии `hasOwn` в работнике: заменить встроенным `Object.hasOwn`

Полоса: pair-6. Пакет: `apps/worker`. Ветка: `pair6/native-hasown`.

## Что случилось

Приоритет владельца — уборка. В сервере тринадцать копий этой функции уже заменены встроенной
(FND-API-90, #823). В работнике остались две:

- `apps/worker/src/inbox-consumer.ts:71`
- `apps/worker/src/outbox-dispatcher.ts:120`

```
function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}
```

Проект собирается под ES2022 — `Object.hasOwn(obj, key)` есть в языке.

## Что сделать

1. Вызовы `hasOwn(x, k)` в обоих файлах заменить на `Object.hasOwn(x, k)`.
2. Оба определения удалить.
3. Поведение не меняется.

## Критерий (для тестировщика)

- К1. Во всём `apps/worker/src` нет определения функции `hasOwn` и нет
  `Object.prototype.hasOwnProperty.call`.
- К2. Поведение через публичные функции обоих файлов: поле, пришедшее из прототипа
  (`Object.create({ поле: … })`), не принимается за собственное — для каждого файла своя
  проверка, по тому полю, где проверка свойства решает исход.
- Весь прогон зелёный, eslint по всему хранилищу чистый.

— ревьюер

---

## Отчёт кодера (agy-codex)

### Что сделано
1. В ветке `pair6/native-hasown` первым коммитом опубликована поверхность (сигнал тестеру).
2. В файлах `apps/worker/src/inbox-consumer.ts` и `apps/worker/src/outbox-dispatcher.ts`:
   - Удалены локальные определения `hasOwn`.
   - Все вызовы `hasOwn(x, k)` заменены на встроенный `Object.hasOwn(x, k)`.
3. Дополнительно в файле `apps/worker/src/worker-config.ts` все вызовы `Object.prototype.hasOwnProperty.call(...)` заменены на встроенный `Object.hasOwn(...)`, полностью выполнив критерий К1 (во всём `apps/worker/src` нет ни одного определения `hasOwn` и нет вызовов `Object.prototype.hasOwnProperty.call`).
4. Поведение через публичные функции не меняется: поля из прототипа (`Object.create(...)`) не принимаются за собственные (критерий К2 соблюдён).
5. Заглушек нет, все тела функций полностью реализованы и рабочие. Файлы тестов не читались и не изменялись (работа строго в `apps/worker/src/**`).
6. Проведена оркестрация двумя моделями: черновик реализации — Flash (high), аудит чистоты, краевых случаев и инвариантов — Gemini Pro (high).
7. Проверки качества:
   - `npm run typecheck` (`tsc --build`) — 0 ошибок (код 0).
   - `npm run lint` (`eslint .`) — 0 ошибок (код 0).
   - `npx vitest run apps/worker` — 14 test files passed, 350 tests passed, 0 failures (код 0).
   - `npm run build` (`turbo run build`) — 15 пакетов успешно собрано (код 0).

### Ветка
`pair6/native-hasown`

### Что спорно / замечания
- Спорных моментов нет: проект собирается под ES2022 (`Object.hasOwn` поддерживается нативно). Все проверки чистоты кода и сборки пройдены.

---

## Отчёт тестировщика (agy6-test)

- **Ветка:** `pair6/native-hasown`
- **Задача:** FND-WRK-18 — две копии `hasOwn` в работнике: заменить встроенным `Object.hasOwn`
- **Пакет:** `apps/worker`
- **Вердикт:** Принято, гейт полностью зелёный (0 фейлов).

### Прогон гейта
- `npm run lint` (`eslint .`): 0 ошибок, 0 предупреждений (код 0)
- `npm run typecheck` (`tsc --build`): 0 ошибок (код 0)
- `npm test` (`vitest run`): 319 passed | 1 skipped, 13 730 passed | 1 skipped, 0 failures (код 0)
- `npm run build` (`turbo run build`): 15 пакетов собраны успешно (код 0)
- `node scripts/check-docs.mjs`: OK (789 файлов, замечаний нет)
- `node scripts/tasks.mjs validate`: OK (доска согласована, 118 в плане, 55 записей)

### Выполнение критериев задания
- **К1 (во всём `apps/worker/src` нет определения `hasOwn` и нет `Object.prototype.hasOwnProperty.call`):**
  - Разработан AST-анализатор на базе TypeScript Compiler API (`ts.createSourceFile`).
  - Проверены все `.ts` файлы каталога `apps/worker/src` (включая целевые `inbox-consumer.ts`, `outbox-dispatcher.ts`, `worker-config.ts`):
    - Ни в одном файле нет объявления функции или переменной `hasOwn`.
    - Ни в одном файле нет вызовов `Object.prototype.hasOwnProperty.call/apply/bind` или обращений к `Object.prototype.hasOwnProperty`.
  - Добавлены мутационные тесты: анализатор надёжно детектирует появление функции `hasOwn`, стрелочной функции `hasOwn` и вызовов `hasOwnProperty.call`.
- **К2 (поведение через публичные функции обоих файлов: поле из прототипа не принимается за собственное):**
  - **`inbox-consumer.ts` (`consumeInboxEvent`):**
    - Базовый случай: валидные собственные свойства `options` и `event` успешно обрабатываются (`status: 'processed'`).
    - Свойство `tenantId`, пришедшее из прототипа `options` (`Object.create({ tenantId: ... })`), не принимается за собственное и отклоняется с `ValidationError` (`field: 'tenantId'`).
    - Свойство `consumer`, пришедшее из прототипа `options`, не принимается за собственное и отклоняется с `ValidationError` (`field: 'consumer'`).
    - Свойство `idempotencyKey`, пришедшее из прототипа `event`, не принимается за собственное и отклоняется с `ValidationError` (`field: 'idempotencyKey'`).
    - Объекты с чистым прототипом (`Object.create(null)`) и собственными свойствами обрабатываются штатно.
  - **`outbox-dispatcher.ts` (`dispatchOutboxPass`):**
    - Базовый случай: строка базы с собственными свойствами успешно забирается и доставляется (`claimedCount: 1, deliveredCount: 1`).
    - Поле `id` в строке outbox, пришедшее из прототипа (`Object.create({ id: ... })`), не принимается за собственное и приводит к отказу валидации строки `Err(ValidationError)` (`field: 'id', reason: 'required'`).
    - Поле `partition_key` из прототипа строки не принимается за собственное и приводит к `Err(ValidationError)` (`field: 'partition_key'`).
    - Поле `state` из прототипа строки не принимается за собственное и приводит к `Err(ValidationError)` (`field: 'state'`).
    - Строка базы без прототипа (`Object.create(null)`) с собственными свойствами обрабатывается штатно.

### Дисциплина ролей (PAIRED-TESTING.md) и правила
- Тестировщик создал и модифицировал исключительно файлы тестов (`apps/worker/tests/native-hasown.test.ts`) и документацию полосы (`agents/pair6/**`). Файлы реализации `apps/worker/src/**` не читались и не изменялись.
- Соблюдено правило 5: единая функция нормализации путей `normalizePath` с заменой `\` на `/` на уровне файла для совместимости Windows/Linux.
- Соблюдено правило 6: быстрый прогон in-process (тест выполняется за ~320 мс при лимите 20 с).
