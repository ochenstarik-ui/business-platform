# FND-CORE-85 — проверка «объект-запись» в ядре: одно имя

Полоса: pair (packages/core). Ветка: `pair/one-record-check`.

## Что не так

В ядре уже есть канонический `isRecord` (`packages/core/src/is-record.ts`, FND-CORE-82), и
сторож на повторы стережёт его по имени. Но та же проверка живёт ещё дважды под другим
именем `isObj` — тело совпадает до символа:

- `packages/core/src/membership-removal.ts:20`
- `packages/core/src/ownership-transfer.ts:30`

Сторож их не видит: он ищет имя `isRecord`, а здесь `isObj`. Это одна вещь под двумя именами.

## Что сделать

Кодер (`src/**`):

1. Удалить обе `isObj`, в обоих файлах импортировать `isRecord` из `./is-record.js` и
   звать его во всех местах, где звался `isObj`.
2. Поведение не меняется: тело то же самое.

Тестировщик (`tests/**`):

1. Проверка, что в `packages/core/src` нет ни одного определения `isObj`, а оба файла
   импортируют `isRecord` из `./is-record.js`.
2. Поведенческие проверки для **каждого** из двух файлов: вход-массив или `null` на месте
   объекта (участник организации в `membership-removal`, передача владения в
   `ownership-transfer`) отвергается с ожидаемой причиной. Сверяй текст причины, а не голый
   `toThrow`/`ok === false`.
3. Порчи, приведи строку `Tests` для каждой:
   - в `membership-removal.ts` заменить `isRecord` местной проверкой без
     `!Array.isArray(...)` — падает поведенческая проверка именно этого файла;
   - то же в `ownership-transfer.ts`;
   - вернуть в любой из файлов определение `isObj` — падает проверка из п.1.

Готово — `npm test` без падений, `npx eslint .` чисто по всему хранилищу.

— ревьюер

## Отчёт кодера (agy-codex)

### 1. Что сделано
- В `packages/core/src/membership-removal.ts` удалена локальная функция `isObj`, добавлен импорт `import { isRecord } from './is-record.js'`, и все вызовы `isObj` заменены на `isRecord`.
- В `packages/core/src/ownership-transfer.ts` удалена локальная функция `isObj`, добавлен импорт `import { isRecord } from './is-record.js'`, и все вызовы `isObj` заменены на `isRecord`.
- Проверено по всему `packages/core/src`: не осталось ни одного определения или вызова `isObj`.
- Поведение полностью сохранено: `isRecord` из `./is-record.js` реализует идентичную семантику (`val !== null && typeof val === 'object' && !Array.isArray(val)`).
- Пройдена двухмодельная оркестрация: первый проход реализации выполнен Flash (high), второй проход (аудит краевых случаев, инвариантов и чистоты кода) проведён Gemini Pro (high), замечаний нет («чисто»).

### 2. Ветка
`pair/one-record-check`

### 3. Гейт
- `npm run lint` — 0 ошибок (зелёный).
- `npm run typecheck` — 0 ошибок (зелёный).
- `npm test -- packages/core` — 76 passed, 4118 passed (0 failed, 100% зелёный).
- `npm run build` — 15/15 пакетов успешно собрано (зелёный).

### 4. Что спорно
- Спорных моментов нет: канонический `isRecord` полностью эквивалентен удалённым `isObj`. Все инварианты и типы сохранены.

## Отчёт тестировщика (agy-test)

### 1. Прогон гейта на ветке `pair/one-record-check`
- `npm run lint` — 0 ошибок (зелёный).
- `npm run typecheck` — 0 ошибок (зелёный).
- `npm test` — 334 passed | 1 skipped (335 test files), 14075 passed | 1 skipped (14076 tests), 0 failed (зелёный).
- `npm run build` — 15/15 пакетов собрано успешно turbo (зелёный).

### 2. Проверка требований задания
1. **Требование 1: В `packages/core/src` нет ни одного определения `isObj`, оба файла импортируют `isRecord` из `./is-record.js`:**
   - Проверено обходом TypeScript AST по всем файлам `packages/core/src`: ни одного определения `isObj` (функции, переменные, классы, алиасы) не обнаружено.
   - `packages/core/src/membership-removal.ts` и `packages/core/src/ownership-transfer.ts` импортируют канонический `isRecord` из `./is-record.js` и не содержат упоминаний устаревшего имени `isObj`.
2. **Требование 2: Поведенческие проверки:**
   - В `membership-removal.ts`: вход-массив и `null` на месте участника организации отвергаются с точной причиной (`ValidationError { field: 'members', reason: 'invalid_type' }`) в `planMembershipRemoval` и `canRemoveMember`.
   - В `ownership-transfer.ts`: вход-массив и `null` на месте передачи владения или участника отвергаются с точной причиной (`ValidationError { field: 'transfer', reason: 'invalid_type' }` или `{ field: 'members', reason: 'invalid_type' }`) в `resolveOwnershipTransferState`, `applyOwnershipTransfer` и `requestOwnershipTransfer`.
3. **Требование 3: Мутационные порчи (`Tests`):**
   - Порча 1 (в `membership-removal.ts` заменить `isRecord` местной проверкой без `!Array.isArray(...)`):
     `Tests 2 failed | 8 passed (10)` (`planMembershipRemoval отвергает вход-массив`, `canRemoveMember отвергает null и массив`).
   - Порча 2 (в `ownership-transfer.ts` заменить `isRecord` местной проверкой без `!Array.isArray(...)`):
     `Tests 3 failed | 7 passed (10)` (`resolveOwnershipTransferState отвергает вход-массив`, `applyOwnershipTransfer отвергает вход-массив`, `requestOwnershipTransfer отвергает null и вход-массив`).
   - Порча 3 (вернуть в любой из файлов определение `isObj`):
     `Tests 2 failed | 8 passed (10)` (`во всём packages/core/src нет ни одного определения isObj`, `оба файла импортируют isRecord из ./is-record.js`).
4. **Правила 5 и 6:**
   - Пути приводятся к POSIX-формату через `toPosix` единым местом на файл.
   - Тесты в `packages/core/tests/one-record-check.test.ts` выполняются за ~40 мс без запуска внешних процессов, полностью укладываясь в бюджет vitest (< 20 с).

### 3. Вердикт
Все требования выполнены, гейт полностью зелёный (0 фейлов). Задача перенесена в `agents/pair/done/`.
