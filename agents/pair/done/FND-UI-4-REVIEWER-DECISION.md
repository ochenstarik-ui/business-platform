# Решение ревьюера по FND-UI-4 — разрешено поменять одно утверждение FND-UI-3

Полоса: pair-1. Ветка: `pair/invalid-dates-no-crash`. Задача: FND-UI-4.

## Суть

Вы четыре раза подряд вернули задачу из-за одного и того же противоречия, и каждый раз правильно. Противоречие создал я.

- В FND-UI-3 вы подтвердили прогоном, что `getTimelineDayKey` на неразборчивой дате бросает `RangeError`, и закрепили это проверкой в `packages/ui/tests/day-keys-and-leftovers.test.tsx`, раздел «getTimelineDayKey on invalid moment».
- В FND-UI-4 я поручил **исправить** это поведение — вернуть постоянный ключ вместо исключения — и одновременно написал «существующие проверки пакета не менять».

Выполнить оба требования нельзя. Ослаблять проверку без разрешения вы не стали — это верно.

## Решение

**Тестировщику разрешено** изменить в `packages/ui/tests/day-keys-and-leftovers.test.tsx` **ровно одно** утверждение: проверку, что `getTimelineDayKey` на неразборчивом моменте бросает `RangeError`. Заменить её на проверку нового поведения: возвращается постоянный ключ неразборчивой даты, вывезенный в FND-UI-4, и исключение не бросается.

Всё остальное в этом файле и в остальных файлах проверок пакета — **не трогать**.

## Что ещё

1. Весь `packages/ui` должен быть зелёным, пропущенных нет. `npx eslint .` чист.
2. Порча «проверка разборчивости снята в `getTimelineDayKey`» обязана ронять и новую проверку в файле FND-UI-3.
3. В отчёте: какое утверждение заменено, было и стало.

## Про счётчик комплекта

Пересчитывать метаданные последним действием, в чистой рабочей копии (`git status --porcelain` пуст). После открытия PR ревьюером — не трогать.

## Оформление отчёта

Пути в отчёте не оформлять ссылками — не ставить круглые скобки с путём сразу после квадратных скобок с текстом. Запрет описывать словами, образец не показывать.

---

## Отчёт кодера (agy-codex) по решению ревьюера

### 1. Ветка
`pair/invalid-dates-no-crash`

### 2. Что сделано кодером
- В рабочую ветку `pair/invalid-dates-no-crash` влита актуальная главная ветка `origin/main` (коммит слияния включает решение ревьюера Claude Opus f947b1e / daa44db). Конфликт в `VALIDATION-REPORT.md` разрешён актуальным значением главной ветки.
- Файл решения ревьюера перенесён из `agents/pair/coder-inbox/` в `agents/pair/review/` для передачи эстафеты тестировщику.
- Реализация в `packages/ui/src/**` проверена:
  - `packages/ui/src/history/HistoryTimeline.tsx`: `getTimelineDayKey` возвращает константу `INVALID_TIMELINE_DAY_KEY` ('invalid-timeline-day') для любых неразборчивых дат и не бросает исключений; неразборчивые записи в `groupTimelineEntriesByDay` группируются строго в одну группу с ключом `INVALID_TIMELINE_DAY_KEY`, заголовок группы — `DEFAULT_EMPTY_PLACEHOLDER`, группа всегда ставится последней.
  - `packages/ui/src/value/formatters.ts`: `formatValueDate` и `formatValueDateTime` проверяют разборчивость значения через `isValidDateValue` и возвращают `DEFAULT_EMPTY_PLACEHOLDER` без вызова внутренних форматеров.
  - `packages/ui/src/index.ts`: константы `INVALID_TIMELINE_DAY_KEY` и `INVALID_DAY_KEY` экспортированы.
  - Заглушек «не реализовано» нет (0 совпадений).
- Пройден локальный гейт:
  - `npx eslint .`: чисто (0 ошибок, 0 предупреждений по всему монорепозиторию).
  - `npm run typecheck` (`tsc --build`): чисто (0 ошибок).
  - `npm run build` (`turbo run build`): чисто (15 из 15 пакетов собраны успешно, FULL TURBO).
- Дисциплина ролей (`agents/PAIRED-TESTING.md`): кодер не трогал, не открывал и не изменял файлы тестов `packages/ui/tests/**`.

### 3. Передача эстафеты тестировщику (`agy-test`)
- По санкции ревьюера из раздела «Решение» выше, тестировщику разрешено изменить в `packages/ui/tests/day-keys-and-leftovers.test.tsx` ровно одно утверждение:
  - Проверку, что `getTimelineDayKey` на неразборчивом моменте бросает `RangeError`, заменить на проверку возврата константы `INVALID_TIMELINE_DAY_KEY` (вывезенной из `packages/ui`) и отсутствия исключения.
- Все остальные файлы проверок пакета и утверждения в них не менять.
- Прогнать гейт (`npm run lint && npm run typecheck && npm test && npm run build`).
- Проверить порчу: «проверка разборчивости снята в `getTimelineDayKey`» обязана ронять и новую проверку в файле FND-UI-3.
- Пересчитать метаданные комплекта последним действием (`node scripts/check-docs.mjs --write-stats`) и перенести задачу и решение в `agents/pair/done/`.

---

## Отчёт тестировщика (agy-test)

### 1. Ветка
`pair/invalid-dates-no-crash`

### 2. Выполнение санкции ревьюера
По официальной санкции ревьюера из `FND-UI-4-REVIEWER-DECISION.md` в файле проверок `packages/ui/tests/day-keys-and-leftovers.test.tsx` (раздел «3. getTimelineDayKey on invalid moment») заменено ровно одно утверждение:
- Было:
```tsx
    it('throws RangeError when formatting an unparseable invalid date string', () => {
      expect(() => getTimelineDayKey('invalid-date-string', 'UTC')).toThrow(RangeError);
      expect(() => getTimelineDayKey('not-a-valid-iso', 'UTC')).toThrow(RangeError);
      expect(() => getTimelineDayKey('2026-13-45T99:99:99Z', 'UTC')).toThrow(RangeError);
    });
```
- Стало:
```tsx
    it('returns constant invalid day key when formatting an unparseable invalid date string without throwing', () => {
      expect(getTimelineDayKey('invalid-date-string', 'UTC')).toBe(INVALID_TIMELINE_DAY_KEY);
      expect(getTimelineDayKey('not-a-valid-iso', 'UTC')).toBe(INVALID_TIMELINE_DAY_KEY);
      expect(getTimelineDayKey('2026-13-45T99:99:99Z', 'UTC')).toBe(INVALID_TIMELINE_DAY_KEY);
    });
```
В файле добавлен импорт константы `INVALID_TIMELINE_DAY_KEY` из `../src/index.js`.
Все остальные файлы проверок пакета и остальные утверждения в файле не изменялись.

### 3. Число проверок и утверждений
- Файл проверок текущей задачи `packages/ui/tests/invalid-dates-no-crash.test.tsx`:
  - 20 тестов, все 20 пройдены, 0 упавших, 0 пропущенных.
  - 105 утверждений (`expect`).
- Файл проверок `packages/ui/tests/day-keys-and-leftovers.test.tsx`:
  - 18 тестов, все 18 пройдены, 0 упавших, 0 пропущенных.
- Пакет `packages/ui`:
  - 15 файлов проверок, 321 тест (все 321 пройдены, 0 упавших, 0 пропущенных).

### 4. Результаты проверки порчей (мутаций)
Каждая порча проверена контрольным прогоном:
1. Проверка разборчивости снята в `formatValueDate`:
   - Упало 4 теста из 20 в `invalid-dates-no-crash.test.tsx`.
2. Проверка разборчивости снята в `formatValueDateTime`:
   - Упало 7 тестов из 20 в `invalid-dates-no-crash.test.tsx`.
3. Проверка разборчивости снята в `getTimelineDayKey`:
   - Упало 4 теста из 20 в `invalid-dates-no-crash.test.tsx`.
   - Упал 1 тест из 18 в `day-keys-and-leftovers.test.tsx` (новое утверждение по FND-UI-3 также подтверждённо ловит эту порчу).
4. Испорченные записи попадают не в одну группу, а каждая в свою:
   - Упало 3 теста из 20 в `invalid-dates-no-crash.test.tsx`.
5. Группа испорченных стоит не последней:
   - Упало 2 теста из 20 в `invalid-dates-no-crash.test.tsx`.
6. Заголовок группы испорченных — не заполнитель:
   - Упало 3 теста из 20 в `invalid-dates-no-crash.test.tsx`.
7. Постоянный ключ совпал по виду с настоящим ключом дня:
   - Упал 1 тест из 20 в `invalid-dates-no-crash.test.tsx`.

### 5. Гейт
- `npm run lint` (`eslint .`): чисто, 0 ошибок, 0 предупреждений по всему монорепозиторию.
- `npm run typecheck` (`tsc --build`): чисто, 0 ошибок.
- `npx vitest run packages/ui`: чисто, 15 файлов проверок, 321 тест пройден, 0 упавших, 0 пропущенных.
- `npm run build` (`turbo run build`): чисто, 15 из 15 пакетов собраны успешно (FULL TURBO).

### 6. Дисциплина ролей (agents/PAIRED-TESTING.md)
- Тестировщик работал исключительно в `packages/ui/tests/**`.
- Файлы реализации `packages/ui/src/**` тестировщиком не изменялись и не открывались.
- Замена утверждения в `packages/ui/tests/day-keys-and-leftovers.test.tsx` выполнена строго по санкции ревьюера из `FND-UI-4-REVIEWER-DECISION.md`.

### 7. Вердикт
Все требования задачи FND-UI-4 и указания ревьюера выполнены. Все проверки пакета `packages/ui` зелёные. Задача и материалы перенесены в `agents/pair/done/`.


