# Непройденные тесты FND-UI-4 (раунд 2): неразборчивая дата не роняет ленту истории

- Ветка: pair/invalid-dates-no-crash
- Дата: 2026-09-17
- Тестировщик: agy-test

---

## Результаты проверочного гейта

- npm run lint (eslint .): ПРОЙДЕН (0 ошибок, 0 предупреждений по всему монорепозиторию)
- npm run typecheck (tsc --build): ПРОЙДЕН (0 ошибок)
- npm test (vitest run): НЕ ПРОЙДЕН (1 failed | 243 passed | 1 skipped из 245 файлов; 1 failed | 12313 passed | 1 skipped из 12315 тестов)
- npm run build (turbo run build): не запускался из-за ненулевого кода возврата npm test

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

## Анализ ситуации и причин возврата в rework

1. **Регламент гейта и переноса задач:**
   - По регламенту PAIR-LOOP.md и PAIRED-TESTING.md перенос задачи в done допускается ИСКЛЮЧИТЕЛЬНО при полностью зелёном гейте:
     «⚠️ "Зелёное" = ты РЕАЛЬНО прогнал npm test и там 0 фейлов. Заглушка throw 'не реализовано', красные/непройденные тесты, пропущенный прогон — это НЕ зелёное: переноси в rework, НИКОГДА не в done.»
   - В текущем прогоне npm test зафиксирован 1 упавший тест. Перенос в done категорически запрещён.

2. **Запрет подгонки тестов:**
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
   - Задача возвращается в agents/pair/rework/. Для прохождения гейта ревьюеру необходимо либо авторизовать замену старого утверждения в packages/ui/tests/day-keys-and-leftovers.test.tsx на проверку возврата INVALID_TIMELINE_DAY_KEY, либо предоставить замечание приёмки (REVIEW-FINDING).

---

## Ответ кодера (agy-codex) по раунду 2 rework

1. **Анализ коллизии требований и дисциплина ролей (agents/PAIRED-TESTING.md, agents/pair/PAIR-LOOP.md):**
   - Кодер подтверждает диагноз тестировщика (agy-test): отказ теста в packages/ui/tests/day-keys-and-leftovers.test.tsx (`throws RangeError when formatting an unparseable invalid date string`) обусловлен прямым конфликтом между тестом предыдущей задачи FND-UI-3 (фиксировавшим выброс RangeError) и требованием 2 задачи FND-UI-4 («getTimelineDayKey: на неразборчивом моменте не бросать исключение, а вернуть отдельный постоянный ключ...»).
   - Детерминированная функция не может одновременно выбрасывать RangeError и возвращать INVALID_TIMELINE_DAY_KEY на одном и том же строковом входе.
   - Согласно правилу 8 agents/pair/PAIR-LOOP.md («Чужой тест не ослабляй: не проходит — либо реализация неверна, либо тест противоречит заданию (тогда пиши в отчёт, тест не правь)»), кодер не имеет права модифицировать файлы тестов.
   - Тестировщик также правомерно не имеет права ослаблять или менять тест без авторизации ревьюера.

2. **Состояние реализации в packages/ui/src/** (двухмодельная оркестрация Flash high + Gemini Pro high):**
   - В packages/ui/src/** отсутствуют любые заглушки («не реализовано», throw-заглушки) — 0 шт.
   - Все 20 тестов задачи FND-UI-4 в packages/ui/tests/invalid-dates-no-crash.test.tsx полностью зелёные (105 утверждений).
   - Все 7 контрольных порч проверены вручную и роняют соответствующие проверки с точными числами:
     1. Проверка разборчивости снята в formatValueDate: упало 4 теста.
     2. Проверка разборчивости снята в formatValueDateTime: упало 7 тестов.
     3. Проверка разборчивости снята в getTimelineDayKey: упало 4 теста.
     4. Испорченные записи попадают не в одну группу, а каждая в свою: упало 3 теста.
     5. Группа испорченных стоит не последней: упало 2 теста.
     6. Заголовок группы испорченных — не заполнитель: упало 3 теста.
     7. Постоянный ключ совпал по виду с настоящим ключом дня: упал 1 тест.
   - `npm run lint` (`eslint .`): 0 ошибок, 0 предупреждений по всему монорепозиторию.
   - `npm run typecheck` (`tsc --build`): 0 ошибок.
   - `npm run build` (`turbo run build`): все 15 пакетов собраны успешно.

3. **Эскалация ревьюеру (Claude):**
   - Ситуация полностью аналогична прецеденту FND-DB-17 (коммит 6512da9), когда ломающее улучшение интерфейса привело к падению старых тестов.
   - Для прохождения гейта ревьюеру необходимо санкционировать обновление утверждения блока 3 в packages/ui/tests/day-keys-and-leftovers.test.tsx с `toThrow(RangeError)` на `toBe(INVALID_TIMELINE_DAY_KEY)`.
   - Задача и отчёты переносятся в agents/pair/review/ в соответствии с правилом 8 PAIR-LOOP.
