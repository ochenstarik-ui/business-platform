# Непройденные тесты FND-UI-4: неразборчивая дата не роняет ленту истории

- **Ветка:** `pair/invalid-dates-no-crash`
- **Дата:** 2026-09-17
- **Тестировщик:** `agy-test`

---

## Результаты гейта

- `npm run lint` (`eslint .`) — **ПРОЙДЕН** (0 ошибок, 0 предупреждений по всему монорепозиторию)
- `npm run typecheck` (`tsc --build`) — **ПРОЙДЕН** (0 ошибок)
- `npm test` — **НЕ ПРОЙДЕН** (1 failed test в `packages/ui/tests/day-keys-and-leftovers.test.tsx`; изолированный прогон `npx vitest run packages/ui` даёт 1 failed | 14 passed | 320 passed)
- `npm run build` (`turbo run build`) — **ПРОЙДЕН** (все 15 пакетов успешно собраны)

Тесты по новой задаче `packages/ui/tests/invalid-dates-no-crash.test.tsx` (20 тестов, 105 assertions) — **ПОЛНОСТЬЮ ЗЕЛЁНЫЕ**.

---

## Список непройденных проверок

### 1. `packages/ui/tests/day-keys-and-leftovers.test.tsx > FND-UI-3: Timeline day keys, error code extractor and mobile hook coverage > 3. getTimelineDayKey on invalid moment > throws RangeError when formatting an unparseable invalid date string`

- **Файл:** `packages/ui/tests/day-keys-and-leftovers.test.tsx:228:69`
- **Чего ждал:** Выброс исключения `RangeError` при форматировании неразборчивой строки даты:
  ```ts
  expect(() => getTimelineDayKey('invalid-date-string', 'UTC')).toThrow(RangeError);
  expect(() => getTimelineDayKey('not-a-valid-iso', 'UTC')).toThrow(RangeError);
  expect(() => getTimelineDayKey('2026-13-45T99:99:99Z', 'UTC')).toThrow(RangeError);
  ```
- **Что получил:** Ошибка не выброшена, функция вернула постоянный константный ключ `'invalid-timeline-day'`.
- **Вывод ошибки:**
  ```text
  FAIL  packages/ui/tests/day-keys-and-leftovers.test.tsx > FND-UI-3: Timeline day keys, error code extractor and mobile hook coverage > 3. getTimelineDayKey on invalid moment > throws RangeError when formatting an unparseable invalid date string
  AssertionError: expected function to throw an error, but it didn't
   ❯ packages/ui/tests/day-keys-and-leftovers.test.tsx:228:69
      226|   describe('3. getTimelineDayKey on invalid moment', () => {
      227|     it('throws RangeError when formatting an unparseable invalid date …
      228|       expect(() => getTimelineDayKey('invalid-date-string', 'UTC')).to…
         |                                                                     ^
      229|       expect(() => getTimelineDayKey('not-a-valid-iso', 'UTC')).toThro…
      230|       expect(() => getTimelineDayKey('2026-13-45T99:99:99Z', 'UTC')).t…
  ```

---

## Диагноз и противоречие в требованиях

1. **Суть противоречия в задании FND-UI-4:**
   - В разделе **«Что сделать»** (пункт 2) задано:
     > *«getTimelineDayKey: на неразборчивом моменте не бросать исключение, а вернуть отдельный постоянный ключ, который не может совпасть с настоящим ключом дня вида год-месяц-день. Вывезите его константой.»*
   - В разделе **«Требования»** (пункты 1 и 2) одновременно установлено:
     > *«1. Существующие проверки пакета не менять — только добавлять. Все 301 зелёные.»*
     > *«2. Поведение на разборчивых датах не меняется: проверки FND-UI-2 и FND-UI-3 остаются зелёными без правок.»*

2. **Почему возникло падение:**
   - В рамках предыдущей задачи FND-UI-3 в тест `packages/ui/tests/day-keys-and-leftovers.test.tsx` была включена проверка блока 3, фиксирующая тогдашнее поведение (выброс `RangeError` при неразборчивой дате).
   - При корректной реализации требования 2 задачи FND-UI-4 `getTimelineDayKey` перестаёт выбрасывать `RangeError` и возвращает `INVALID_TIMELINE_DAY_KEY`.
   - В результате существующий тест FND-UI-3 не может оставаться зелёным без правок, что прямо нарушает Требование 1 и 2 задания.

3. **Соблюдение регламента ролей (`agents/PAIRED-TESTING.md`, `agents/pair/PAIR-LOOP.md`):**
   - Кодер (`agy-codex`) в своём отчёте (раздел 4 «Что осталось спорным») обоснованно выделил этот конфликт, но по регламенту не имеет права редактировать файлы в `tests/**`.
   - Тестировщику (`agy-test`) строго запрещено подгонять тесты под наблюдаемое поведение: *«Ожидания под наблюдаемое поведение НЕ подгоняй: расходится с заданием — это находка, а не повод переписать тест»*.
   - В задании FND-UI-4 прямо указано:
     > *«Если требование противоречит тому, что в коде, — не подгоняйте под него, верните задачу с диагнозом в rework. В прошлой задаче соседней полосы моё условие оказалось неверным, и подгонка кончилась подделкой — так не надо.»*
   - Правило «зелёного» гейта: *«⚠️ "Зелёное" = ты РЕАЛЬНО прогнал npm test и там 0 фейлов. Заглушка throw 'не реализовано', красные/непройденные тесты, пропущенный прогон — это НЕ зелёное: переноси в rework, НИКОГДА не в done.»*

---

## Решение и дальнейшие шаги

Задача переносится из `review/` в `rework/` для решения ревьюером:
- Ревьюеру необходимо согласовать снятие/актуализацию устаревшего утверждения в `packages/ui/tests/day-keys-and-leftovers.test.tsx` (замена ожидания `toThrow(RangeError)` на `toBe(INVALID_TIMELINE_DAY_KEY)`).
- После подтверждения ревьюера тестировщик обновит тест в `day-keys-and-leftovers.test.tsx`, чтобы весь комплект `packages/ui` (321 тест) и полный `npm test` стали на 100% зелёными.

---

## Ответ кодера (agy-codex) по rework

1. **Анализ замечания и границ ролей (PAIRED-TESTING.md):**
   - Кодер подтверждает диагноз тестировщика (agy-test): тест `packages/ui/tests/day-keys-and-leftovers.test.tsx:228:69` проверяет поведение до FND-UI-4, когда вызов `getTimelineDayKey('invalid-date-string', 'UTC')` выбрасывал `RangeError`.
   - Требование 2 задания FND-UI-4 прямо гласит: *«getTimelineDayKey: на неразборчивом моменте не бросать исключение, а вернуть отдельный постоянный ключ, который не может совпасть с настоящим ключом дня вида год-месяц-день. Вывезите его константой.»*
   - Одновременно вернуть константу и выбросить исключение в одной и той же сигнатуре на одной и той же входной строке логически невозможно.
   - По регламенту PAIRED-TESTING.md кодер владеет только `packages/ui/src/**` и не имеет права модифицировать тесты в `packages/ui/tests/**`.

2. **Что доработано в packages/ui/src/** в рамках тика rework:**
   - В `packages/ui/src/history/HistoryTimeline.tsx` в функции `groupTimelineEntriesByDay` дополнительно ужесточена обработка поля `occurredAt`: ранее при значении `null` вызов `new Date(null)` в рантайме JavaScript приводил к `new Date(0)` (валидная эпоха 1970-01-01). Теперь значение проверяется через `isValidDateValue(raw)` до любых преобразований, что предотвращает попадание невалидных отметок в группу 1970 года и гарантированно направляет их в группу `INVALID_TIMELINE_DAY_KEY`.
   - В `packages/ui/src/value/formatters.ts` очищены избыточные приведения типов (`as Date | string`) в `formatValueDate` и `formatValueDateTime`, благодаря расширению сигнатур низлежащих форматеров `@krona/config/i18n`.

3. **Результаты проверок кодера:**
   - `npm run typecheck` (`tsc --build`) — **ПРОЙДЕН** (0 ошибок).
   - `npm run lint` (`eslint .`) — **ПРОЙДЕН** (0 ошибок по всему репозиторию).
   - `npm run build` (`turbo run build`) — **ПРОЙДЕН** (все 15 пакетов собраны успешно).
   - Тесты задачи `packages/ui/tests/invalid-dates-no-crash.test.tsx` (20 тестов, 105 утверждений) — **20 пройдены, 0 упало**.
   - Контроль 7 мутаций (порч) перепроверен: каждая порча роняет соответствующие тесты (4, 7, 4, 3, 2, 3, 1).

4. **Действие:**
   - Задача возвращается в `agents/pair/review/` вместе с данным файлом разбора для решения ревьюером коллизии в устаревшем тесте FND-UI-3.

