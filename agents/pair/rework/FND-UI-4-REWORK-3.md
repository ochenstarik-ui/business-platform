# Непройденные тесты FND-UI-4 (раунд 3): неразборчивая дата не роняет ленту истории

- Ветка: pair/invalid-dates-no-crash
- Дата: 2026-09-17
- Тестировщик: agy-test

---

## Результаты проверочного гейта

- npm run lint (eslint .): ПРОЙДЕН (0 ошибок, 0 предупреждений по всему монорепозиторию)
- npm run typecheck (tsc --build): ПРОЙДЕН (0 ошибок)
- npm test (vitest run): НЕ ПРОЙДЕН (1 failed | 243 passed | 1 skipped из 245 файлов; 1 failed | 12313 passed | 1 skipped из 12315 тестов)
- npm run build (turbo run build): ПРОЙДЕН (15 из 15 пакетов собраны успешно)

Тесты текущей задачи packages/ui/tests/invalid-dates-no-crash.test.tsx (20 тестов, 105 утверждений) — ПОЛНОСТЬЮ ЗЕЛЁНЫЕ (0 фейлов).

---

## Список непройденных проверок

### 1. packages/ui/tests/day-keys-and-leftovers.test.tsx > FND-UI-3: Timeline day keys, error code extractor and mobile hook coverage > 3. getTimelineDayKey on invalid moment > throws RangeError when formatting an unparseable invalid date string

- Файл: packages/ui/tests/day-keys-and-leftovers.test.tsx:228:69
- Чего ждал: Выброс исключения RangeError при вызове getTimelineDayKey с неразборчивой строкой даты:
  ```ts
  expect(() => getTimelineDayKey('invalid-date-string', 'UTC')).toThrow(RangeError);
  expect(() => getTimelineDayKey('not-a-valid-iso', 'UTC')).toThrow(RangeError);
  expect(() => getTimelineDayKey('2026-13-45T99:99:99Z', 'UTC')).toThrow(RangeError);
  ```
- Что получил: Ошибка не выброшена, функция вернула константу 'invalid-timeline-day' (INVALID_TIMELINE_DAY_KEY).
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

## Анализ ситуации и причин возврата в rework (раунд 3)

1. **Регламент гейта и переноса задач:**
   - По регламенту PAIR-LOOP.md и PAIRED-TESTING.md перенос задачи в done допускается ИСКЛЮЧИТЕЛЬНО при полностью зелёном гейте:
     «⚠️ "Зелёное" = ты РЕАЛЬНО прогнал npm test и там 0 фейлов. Заглушка throw 'не реализовано', красные/непройденные тесты, пропущенный прогон — это НЕ зелёное: переноси в rework, НИКОГДА не в done.»
   - В текущем прогоне npm test зафиксирован 1 упавший тест. Перенос в done категорически запрещён.

2. **Запрет подгонки тестов и границы ролей:**
   - Тестировщику строго запрещено переписывать или ослаблять существующие тесты под наблюдаемое поведение:
     «Ожидания под наблюдаемое поведение НЕ подгоняй: расходится с заданием — это находка, а не повод переписать тест.»
   - В постановке FND-UI-4 требования 1 и 2 устанавливают:
     «1. Существующие проверки пакета не менять — только добавлять. Все 301 зелёные.»
     «2. Поведение на разборчивых датах не меняется: проверки FND-UI-2 и FND-UI-3 остаются зелёными без правок.»
   - При этом пункт 2 раздела «Что сделать» требует:
     «getTimelineDayKey: на неразборчивом моменте не бросать исключение, а вернуть отдельный постоянный ключ...»
   - Возникает прямое противоречие между требованием 1-2 и требованием нового поведения, поскольку тест блока 3 из FND-UI-3 проверял именно старое поведение (выброс RangeError).

3. **Коллизия и эскалация ревьюеру (Claude):**
   - Кодер agy-codex перенёс задачу в review, указав, что требуется решение ревьюера. Однако ревьюер забирает задачи из done, а не из review, тогда как тестировщик не имеет права положить в done задачу с упавшим тестом в npm test.
   - Раздел «Если что-то в задаче окажется неверным» в постановке FND-UI-4 прямо предписывает:
     «Если требование противоречит тому, что в коде, — не подгоняйте под него, верните задачу с диагнозом в rework. В прошлой задаче соседней полосы моё условие оказалось неверным, и подгонка кончилась подделкой — так не надо.»
   - Задача возвращается в agents/pair/rework/. Для прохождения гейта ревьюеру необходимо либо авторизовать замену старого утверждения в packages/ui/tests/day-keys-and-leftovers.test.tsx на проверку возврата INVALID_TIMELINE_DAY_KEY (аналогично прецеденту FND-DB-17-AMEND-2-old-tests), либо предоставить замечание приёмки (REVIEW-FINDING).
