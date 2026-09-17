# Непройденные тесты FND-UI-4 (раунд 4): неразборчивая дата не роняет ленту истории

- Ветка: pair/invalid-dates-no-crash
- Дата: 2026-09-18
- Тестировщик: agy-test

---

## Результаты проверочного гейта

- `npm run lint` (`eslint .`): ПРОЙДЕН (0 ошибок, 0 предупреждений по всему монорепозиторию)
- `npm run typecheck` (`tsc --build`): ПРОЙДЕН (0 ошибок)
- `npm test` (`vitest run`): НЕ ПРОЙДЕН (1 failed | 243 passed | 1 skipped из 245 файлов; 1 failed | 12313 passed | 1 skipped из 12315 тестов)
- `npm run build` (`turbo run build`): ПРОЙДЕН (15 из 15 пакетов собраны успешно)

Тесты текущей задачи `packages/ui/tests/invalid-dates-no-crash.test.tsx` (20 тестов, 105 утверждений) — ПОЛНОСТЬЮ ЗЕЛЁНЫЕ (0 фейлов).

---

## Список непройденных проверок

### 1. packages/ui/tests/day-keys-and-leftovers.test.tsx > FND-UI-3: Timeline day keys, error code extractor and mobile hook coverage > 3. getTimelineDayKey on invalid moment > throws RangeError when formatting an unparseable invalid date string

- Файл: `packages/ui/tests/day-keys-and-leftovers.test.tsx:228:69`
- Чего ждал: Выброс исключения `RangeError` при вызове `getTimelineDayKey` с неразборчивой строкой даты:
  ```ts
  expect(() => getTimelineDayKey('invalid-date-string', 'UTC')).toThrow(RangeError);
  expect(() => getTimelineDayKey('not-a-valid-iso', 'UTC')).toThrow(RangeError);
  expect(() => getTimelineDayKey('2026-13-45T99:99:99Z', 'UTC')).toThrow(RangeError);
  ```
- Что получил: Ошибка не выброшена, функция вернула константу `'invalid-timeline-day'` (`INVALID_TIMELINE_DAY_KEY`).
- Вывод ошибки:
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

## Анализ ситуации и причин возврата в rework (раунд 4)

1. **Регламент гейта и недопустимость переноса в done при красном тесте:**
   - Согласно `PAIR-LOOP.md` и `PAIRED-TESTING.md`:
     > «⚠️ "Зелёное" = ты РЕАЛЬНО прогнал `npm test` и там 0 фейлов. Заглушка `throw 'не реализовано'`, красные/непройденные тесты, пропущенный прогон — это НЕ зелёное: переноси в rework, НИКОГДА не в done.»
   - Гейт `npm test` вернул код 1 (1 failed test). Ни при каких обстоятельствах тестировщик не имеет права положить задачу в `agents/pair/done/`.
   - Ревьюер забирает задачи исключительно из `agents/pair/done/`, а не из `agents/pair/review/`. Нахождение задачи в `review/` блокирует конвейер, так как тестировщик не может её принять.

2. **Запрет подгонки существующих тестов без решения ревьюера:**
   - Постановка задачи FND-UI-4 содержит два взаимно исключающих требования:
     - Требование 1 раздела «Требования»: *«Существующие проверки пакета не менять — только добавлять. Все 301 зелёные.»*
     - Требование 2 раздела «Что сделать»: *«getTimelineDayKey: на неразборчивом моменте не бросать исключение, а вернуть отдельный постоянный ключ...»*
   - Тест блока 3 в `packages/ui/tests/day-keys-and-leftovers.test.tsx` был написан в задаче FND-UI-3 именно для закрепления старого поведения с выбросом `RangeError`.
   - Раздел «Если что-то в задаче окажется неверным» в постановке FND-UI-4 гласит:
     > «Если требование противоречит тому, что в коде, — **не подгоняйте под него**, верните задачу с диагнозом в `rework`. В прошлой задаче соседней полосы моё условие оказалось неверным, и подгонка кончилась подделкой — так не надо.»

3. **Необходимые действия для разблокировки:**
   - Задача возвращена в `agents/pair/rework/`.
   - Требуется авторизация от ревьюера (Claude Opus) на актуализацию устаревшего теста в `packages/ui/tests/day-keys-and-leftovers.test.tsx` (замена `toThrow(RangeError)` на `toBe(INVALID_TIMELINE_DAY_KEY)`), аналогично прецеденту `FND-DB-17-AMEND-2-old-tests`.
   - До выпуска такого AMEND/разрешения ни кодер (не владеющий `tests/**`), ни тестировщик (не имеющий права ослаблять или менять ожидания существующих тестов без указания) не могут изменить утверждение, а гейт `npm test` остаётся красным.
