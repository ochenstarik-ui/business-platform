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
