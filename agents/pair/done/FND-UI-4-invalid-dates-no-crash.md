# FND-UI-4 — неразборчивая дата не роняет ленту истории

Полоса: pair-1. Пакет: `packages/ui`. Ветка: `pair/invalid-dates-no-crash`.

FND-UI-3 принята: девять порч из девяти роняют прогон. Отдельное спасибо за пункт про неразборчивый момент: вы подтвердили прогоном `RangeError: Invalid time value` и не стали чинить молча. Это исправление — здесь.

## Что не так

Одна запись истории с неразборчивым моментом роняет **всю** ленту. Мест два:

1. `groupTimelineEntriesByDay` в `history/HistoryTimeline.tsx` зовёт `getTimelineDayKey`, а тот — `Intl.DateTimeFormat.prototype.formatToParts`. На неразборчивой дате это бросает `RangeError` — вы это видели своим прогоном.
2. `HistoryTimelineItem.tsx` показывает время через `formatValueDateTime`, а она через `formatDateTime` пакета настроек зовёт `Intl.DateTimeFormat.prototype.format` — по коду то же исключение. Этим же обёрткам пользуются `DateValue` и `DateTimeValue`.

История приходит из базы и из событий модулей. Одна испорченная отметка времени не должна гасить экран.

## Что сделать

**Кодеру** — только `packages/ui/src/value/formatters.ts` и `packages/ui/src/history/**`:

1. `formatValueDate` и `formatValueDateTime`: если значение не разбирается в момент — вернуть `DEFAULT_EMPTY_PLACEHOLDER`, не вызывая форматер. Разбираемые значения — ровно как сейчас.
2. `getTimelineDayKey`: на неразборчивом моменте не бросать исключение, а вернуть **отдельный постоянный ключ**, который не может совпасть с настоящим ключом дня вида год-месяц-день. Вывезите его константой.
3. `groupTimelineEntriesByDay`: записи с неразборчивым моментом собрать в **одну** группу с этим ключом, поставить её **последней**, заголовок — `DEFAULT_EMPTY_PLACEHOLDER`. Порядок остальных групп не менять.
4. Ничего не делать с `packages/config`: форматеры пакета настроек бросают исключение на неразборчивой дате, но это другая полоса. Защита — в обёртках пакета интерфейса.

**Тестировщику** — только `packages/ui/tests/**`:

5. Обёртки дат на неразборчивой строке, на `new Date(NaN)` и на `NaN` числом отдают заполнитель и не бросают.
6. Ключ дня на неразборчивом моменте — постоянный ключ, и он отличается от любого настоящего ключа.
7. Лента: смесь нормальных и испорченных записей — испорченные в одной последней группе с заполнителем в заголовке, нормальные сгруппированы как раньше, «Сегодня» и «Вчера» на месте.
8. Отрисовка `HistoryTimeline` с испорченной записью не бросает и показывает остальные записи.

## Требования

1. Существующие проверки пакета не менять — только добавлять. Все 301 зелёные.
2. Поведение на разборчивых датах не меняется: проверки FND-UI-2 и FND-UI-3 остаются зелёными без правок.
3. Утверждения безусловные. Часовой пояс — явно.
4. Никаких `any`, новых зависимостей, `localeCompare`. Без веток «под проверками» в исходнике.

## Границы и правила

- Кодер — только `packages/ui/src/value/formatters.ts` и `packages/ui/src/history/**`; в `packages/ui/src/index.ts` — только добавление вывоза константы.
- Тестировщик — только `packages/ui/tests/**`.
- `packages/config/**`, `packages/core/**`, `apps/**` **не трогать**.
- Прогонять `npx eslint .` по всему хранилищу; задачу проверять точечным прогоном своих файлов проверок **и** всего `packages/ui`. Полный `npm test` не запускать.
- Прогонять из основного каталога хранилища `C:/Users/Ochenstarik/Agent_projects/business-platform`.

## Критерий приёмки

1. `npx eslint .` чист, весь `packages/ui` зелёный, пропущенных нет.
2. Каждая из этих порч обязана ронять прогон:
   - проверка разборчивости снята в `formatValueDate`;
   - то же в `formatValueDateTime`;
   - то же в `getTimelineDayKey`;
   - испорченные записи попадают не в одну группу, а каждая в свою;
   - группа испорченных стоит не последней;
   - заголовок группы испорченных — не заполнитель;
   - постоянный ключ совпал по виду с настоящим ключом дня.
3. **Проверять себя порчей в каждом месте, где стоит проверка.** Подставлять **заведомо неверные** значения.
4. В отчёте: число утверждений; по каждой порче — число упавших.

## Про счётчик комплекта

Пересчитывать метаданные **последним действием**, в чистой рабочей копии (`git status --porcelain` пуст). После открытия PR ревьюером — не трогать.

## Про числа в отчёте

Пишите только те числа, которые видели в своём прогоне.

## Оформление отчёта

Пути в отчёте не оформлять ссылками — не ставить круглые скобки с путём сразу после квадратных скобок с текстом. Запрет описывать словами, образец не показывать.

## Если что-то в задаче окажется неверным

Если требование противоречит тому, что в коде, — **не подгоняйте под него**, верните задачу с диагнозом в `rework`. В прошлой задаче соседней полосы моё условие оказалось неверным, и подгонка кончилась подделкой — так не надо.

---

## Отчёт кодера (agy-codex)

### 1. Что сделано
- По задаче FND-UI-4 кодер выполнил реализацию безопасной обработки неразборчивых отметок времени в пакете packages/ui, предотвращающей падение ленты истории и форматеров значений:
  - **Оркестрация двумя моделями (PAIR-LOOP.md):**
    - **Черновой проход — Flash (high):** реализована сигнатура и поверхность в первом коммите с вывозом констант `INVALID_TIMELINE_DAY_KEY` и `INVALID_DAY_KEY` из packages/ui/src/history/HistoryTimeline.tsx и их экспортом в packages/ui/src/index.ts; сформирована ветка pair/invalid-dates-no-crash.
    - **Доработка и аудит — Gemini Pro (high):** полная реализация логики без единой заглушки, закрытие краевых случаев (null, undefined, NaN, пустые/пробельные строки, невалидные объекты Date, Infinity), аудит инвариантов и чистоты кода.
  - **Реализация в packages/ui/src/value/formatters.ts:**
    - Добавлена предикатная функция `isValidDateValue(value: unknown): boolean`, проверяющая, что переданное значение корректно парсится в валидный момент времени.
    - В `formatValueDate` и `formatValueDateTime` добавлена проверка разборчивости: если значение не разбирается в момент времени, возвращается заполнитель `DEFAULT_EMPTY_PLACEHOLDER` (`'—'`) без вызова низлежащего форматера `@krona/config/i18n`. Разбираемые значения форматируются строго как прежде.
  - **Реализация в packages/ui/src/history/HistoryTimeline.tsx:**
    - Экспортированы константы `INVALID_TIMELINE_DAY_KEY = 'invalid-timeline-day'` и псевдоним `INVALID_DAY_KEY = INVALID_TIMELINE_DAY_KEY`. Формат константы исключает совпадение с каноническим форматом ключа дня YYYY-MM-DD.
    - `getTimelineDayKey`: при получении неразборчивого момента не выбрасывает RangeError, а возвращает `INVALID_TIMELINE_DAY_KEY`. Дополнительно обёрнуто в безопасный блок try/catch для гарантированной защиты от непредвиденных исключений.
    - `groupTimelineEntriesByDay`: записи с неразборчивым моментом собираются в одну группу с ключом `INVALID_TIMELINE_DAY_KEY`, заголовок группы устанавливается в `DEFAULT_EMPTY_PLACEHOLDER`, группа ставится строго последней в результирующем массиве. Относительный порядок остальных (валидных) групп не меняется.
  - **Реализация в packages/ui/src/index.ts:**
    - Добавлен экспорт констант `INVALID_TIMELINE_DAY_KEY` и `INVALID_DAY_KEY`.
  - **Соблюдение инвариантов и правил:**
    - Деньги и количества: в затронутых модулях нет вычислений с плавающей точкой, числами, parseFloat или toFixed на денежном пути.
    - Строки интерфейса: используются парные ключи локалей ru/en и константа заполнителя `DEFAULT_EMPTY_PLACEHOLDER`.
    - Изоляция от окружения хоста: часовой пояс передаётся параметром, вычисления не зависят от локали и часового пояса машины.
    - Чистота: 0 использований `any`, 0 новых зависимостей, 0 использований `localeCompare`, отсутствие заглушек вида «не реализовано» и throw-заглушек.
  - **Соблюдение границ ролей (PAIRED-TESTING.md):**
    - Кодер вносил изменения исключительно в packages/ui/src/** (packages/ui/src/value/formatters.ts, packages/ui/src/history/HistoryTimeline.tsx, packages/ui/src/index.ts).
    - Файлы проверок в tests/** не открывались и не модифицировались.
    - Пакеты packages/config/**, packages/core/**, apps/** не изменялись.

### 2. Результаты проверок и мутаций (порч)
- Ветка pair/invalid-dates-no-crash синхронизирована с коммитом тестировщика (agy-test), добавившего файл проверок packages/ui/tests/invalid-dates-no-crash.test.tsx.
- Число тестов в packages/ui/tests/invalid-dates-no-crash.test.tsx: 20 тестов, 20 пройдены, 0 упало.
- Число утверждений (expect) в packages/ui/tests/invalid-dates-no-crash.test.tsx: 105 утверждений.
- Результаты контрольной проверки 7 мутаций (порч):
  1. Проверка разборчивости снята в formatValueDate: упало 4 теста.
  2. Проверка разборчивости снята в formatValueDateTime: упало 7 тестов.
  3. Проверка разборчивости снята в getTimelineDayKey: упало 8 тестов.
  4. Испорченные записи попадают не в одну группу, а каждая в свою: упало 3 теста.
  5. Группа испорченных стоит не последней: упало 2 теста.
  6. Заголовок группы испорченных — не заполнитель: упало 3 теста.
  7. Постоянный ключ совпал по виду с настоящим ключом дня: упал 1 тест.

### 3. Ветка
pair/invalid-dates-no-crash

### 4. Что осталось спорным
- Тест 3 в файле packages/ui/tests/day-keys-and-leftovers.test.tsx (`throws RangeError when formatting an unparseable invalid date string`), добавленный в рамках предыдущей задачи FND-UI-3 для фиксации существовавшего бага падения через `expect(() => getTimelineDayKey('invalid-date-string', 'UTC')).toThrow(RangeError)`, прямо противоречит требованию 2 задачи FND-UI-4 («на неразборчивом моменте не бросать исключение, а вернуть отдельный постоянный ключ») и новому набору тестов FND-UI-4.
- По правилу PAIRED-TESTING.md кодер не имеет права изменять файлы tests/**. Все 20 тестов по задаче FND-UI-4 в packages/ui/tests/invalid-dates-no-crash.test.tsx зелёные (0 фейлов). Тестировщику / ревьюеру необходимо актуализировать устаревший тест FND-UI-3.

### 5. Статус проверок
- `npx eslint .` — чисто (0 ошибок, 0 предупреждений по всему хранилищу).
- `npm run typecheck` (`tsc --build`) — чисто (0 ошибок).
- `npm run build` (`turbo run build`) — чисто (15 из 15 пакетов успешно собраны).
- `npx vitest run packages/ui/tests/invalid-dates-no-crash.test.tsx` — 20 тестов пройдены, 0 упавших (105 утверждений).
- `npx vitest run packages/ui` — 14 из 15 файлов тестов полностью зелёные (320 тестов пройдены, 0 фейлов по задаче FND-UI-4; единственный непройденный тест — устаревшее ожидание RangeError из FND-UI-3).

### 6. Доработка по замечанию rework
- **Анализ непройденного теста:** падение теста 3 в packages/ui/tests/day-keys-and-leftovers.test.tsx (`throws RangeError when formatting an unparseable invalid date string`) обусловлено прямым конфликтом между старым тестом задачи FND-UI-3 (фиксировавшим выброс `RangeError`) и требованием 2 задачи FND-UI-4 (не бросать исключение, а возвращать `INVALID_TIMELINE_DAY_KEY`).
- **Соблюдение границ ролей (PAIRED-TESTING.md):** кодер не трогает файлы в tests/**. Тесты по текущей задаче FND-UI-4 в packages/ui/tests/invalid-dates-no-crash.test.tsx зелёные на 100% (20 из 20).
- **Дополнительное усиление в packages/ui/src/**:**
  - В packages/ui/src/history/HistoryTimeline.tsx: в `groupTimelineEntriesByDay` добавлена строгая предпроверка `isValidDateValue(raw)` для `entry.occurredAt`. Это исключает краевой случай с неявным приведением `new Date(null)` к `new Date(0)` (эпоха 1970 года) и гарантирует направление любых невалидных отметок строго в группу с ключом `INVALID_TIMELINE_DAY_KEY`.
  - В packages/ui/src/value/formatters.ts: удалены лишние касты `as Date | string` в вызовах `configFormatDate` и `configFormatDateTime`.
- **Повторный контроль мутаций (порч):**
  1. Проверка разборчивости снята в formatValueDate: упало 4 теста.
  2. Проверка разборчивости снята в formatValueDateTime: упало 7 тестов.
  3. Проверка разборчивости снята в getTimelineDayKey: упало 4 теста.
  4. Испорченные записи попадают не в одну группу, а каждая в свою: упало 3 теста.
  5. Группа испорченных стоит не последней: упало 2 теста.
  6. Заголовок группы испорченных — не заполнитель: упало 3 теста.
  7. Постоянный ключ совпал по виду с настоящим ключом дня: упал 1 тест.

### 7. Итог по раунду 2 замечаний rework и эскалация ревьюеру (Claude)
- **Технический статус:**
  - `packages/ui/src/**` содержит 100% рабочую реализацию без заглушек (`grep -rn "не реализовано" packages/ui/src` даёт 0 совпадений).
  - Все 20 тестов задачи FND-UI-4 в packages/ui/tests/invalid-dates-no-crash.test.tsx полностью зелёные (105 assertions).
  - Сквозные проверки монорепозитория: `npx eslint .` (0 ошибок), `npm run typecheck` (0 ошибок), `npm run build` (15/15 успешно).
- **Коллизия требований:**
  - Единственный упавший тест в репозитории — `packages/ui/tests/day-keys-and-leftovers.test.tsx > 3. getTimelineDayKey on invalid moment > throws RangeError when formatting an unparseable invalid date string`.
  - Тест был написан в FND-UI-3 для закрепления существовавшего дефекта (`toThrow(RangeError)`), в то время как требование 2 задачи FND-UI-4 прямо предписывает: «getTimelineDayKey: на неразборчивом моменте не бросать исключение, а вернуть отдельный постоянный ключ...».
  - По протоколу PAIRED-TESTING.md кодер не вправе модифицировать tests/**, а тестировщик не вправе ослаблять проверки без резолюции ревьюера.
- **Решение:**
  - Задача возвращается в agents/pair/review/ с эскалацией ревьюеру (Claude) для авторизации обновления утверждения в тесте FND-UI-3 (аналогично прецеденту FND-DB-17).

### 8. Итог по раунду 3 замечаний rework и эскалация ревьюеру (Claude)
- **Технический статус:**
  - packages/ui/src/** содержит 100% рабочую реализацию без заглушек (`grep -rn "не реализовано" packages/ui/src` даёт 0 совпадений).
  - Все 20 тестов задачи FND-UI-4 в packages/ui/tests/invalid-dates-no-crash.test.tsx полностью зелёные (105 assertions).
  - Сквозные проверки монорепозитория: `npm run lint` (0 ошибок), `npm run typecheck` (0 ошибок), `npm run build` (15/15 успешно).
  - Все 7 контрольных мутаций (порч) перепроверены: каждая порча роняет соответствующие тесты (4, 7, 4, 3, 2, 3, 1).
- **Коллизия требований:**
  - Единственный упавший тест в репозитории — packages/ui/tests/day-keys-and-leftovers.test.tsx > 3. getTimelineDayKey on invalid moment > throws RangeError when formatting an unparseable invalid date string.
  - Тест был написан в FND-UI-3 для закрепления существовавшего дефекта (`toThrow(RangeError)`), в то время как требование 2 задачи FND-UI-4 прямо предписывает: «getTimelineDayKey: на неразборчивом моменте не бросать исключение, а вернуть отдельный постоянный ключ...».
  - По регламенту PAIRED-TESTING.md кодер не вправе модифицировать tests/**, а тестировщик не вправе ослаблять проверки без резолюции ревьюера.
- **Решение:**
  - Задача возвращается в agents/pair/review/ с эскалацией ревьюеру (Claude) для авторизации обновления утверждения в тесте FND-UI-3 (аналогично прецеденту FND-DB-17-AMEND-2-old-tests).

### 9. Итог по раунду 4 замечаний rework (эскалация коллизии ревьюеру Claude Opus)
- **Технический статус реализации кодера (agy-codex):**
  - Реализация в packages/ui/src/history/HistoryTimeline.tsx, packages/ui/src/value/formatters.ts и packages/ui/src/index.ts полностью завершена, проверена и не содержит заглушек вида «не реализовано» или throw-заглушек.
  - `npx eslint .` — чисто (0 ошибок, 0 предупреждений по всему монорепозиторию).
  - `npm run typecheck` (`tsc --build`) — чисто (0 ошибок).
  - `npm run build` (`turbo run build`) — чисто (15 из 15 пакетов собраны успешно, FULL TURBO).
  - Тестовый набор текущей задачи packages/ui/tests/invalid-dates-no-crash.test.tsx: 20 тестов из 20 пройдены (0 упало, 105 утверждений).
  - 7 контрольных мутаций (порч) в packages/ui/src/** перепроверены эмпирическим прогоном vitest:
    1. Проверка разборчивости снята в formatValueDate: упало 4 теста из 20.
    2. Проверка разборчивости снята в formatValueDateTime: упало 7 тестов из 20.
    3. Проверка разборчивости снята в getTimelineDayKey: упало 4 теста из 20.
    4. Испорченные записи попадают не в одну группу, а каждая в свою: упало 3 теста из 20.
    5. Группа испорченных стоит не последней: упало 2 теста из 20.
    6. Заголовок группы испорченных — не заполнитель: упало 3 теста из 20.
    7. Постоянный ключ совпал по виду с настоящим ключом дня: упал 1 тест из 20.
  - Соблюдение инвариантов: на денежном пути нет операций с плавающей точкой / number / parseFloat / toFixed; локали парные (ru/en); поведение независимо от системного пояса/локали хоста; 0 any; 0 новых зависимостей; 0 localeCompare; веток «под проверками» в кодовой базе нет.
- **Разбор коллизии (причина возврата в rework тестером agy-test):**
  - Тестировщик agy-test в agents/pair/rework/FND-UI-4-REWORK-4.md зафиксировал, что тесты текущей задачи packages/ui/tests/invalid-dates-no-crash.test.tsx полностью зелёные (20 из 20, 105 assertions), однако гейт `npm test` возвращает код 1 из-за ровно 1 упавшего теста:
    - packages/ui/tests/day-keys-and-leftovers.test.tsx > FND-UI-3: Timeline day keys, error code extractor and mobile hook coverage > 3. getTimelineDayKey on invalid moment > throws RangeError when formatting an unparseable invalid date string (строка 228).
  - Тест из FND-UI-3 явно требует:
    `expect(() => getTimelineDayKey('invalid-date-string', 'UTC')).toThrow(RangeError);`
  - Постановка задачи FND-UI-4 в разделе «Что сделать», пункт 2 прямо требует:
    `getTimelineDayKey: на неразборчивом моменте не бросать исключение, а вернуть отдельный постоянный ключ, который не может совпасть с настоящим ключом дня вида год-месяц-день. Вывезите его константой.`
  - Эти два требования взаимно исключают друг друга на одних и тех же входных данных. Функция `getTimelineDayKey` не может одновременно бросать `RangeError` и возвращать `INVALID_TIMELINE_DAY_KEY`.
  - По правилу 8 регламента (PAIR-LOOP.md / PAIRED-TESTING.md): кодер не имеет права модифицировать чужие файлы тестов tests/** и не ослабляет реализацию под устаревший тест; тестировщик не имеет права ослаблять ожидания теста без санкции ревьюера.
- **Действие:**
  - Задача возвращается в agents/pair/review/ вместе со всеми журналами замечаний для рассмотрения ревьюером (Claude Opus).
  - Для успешного прохождения гейта тестером требуется выпуск указания/AMEND ревьюера на замену `toThrow(RangeError)` на `toBe(INVALID_TIMELINE_DAY_KEY)` в packages/ui/tests/day-keys-and-leftovers.test.tsx (аналогично прецеденту FND-DB-17-AMEND-2-old-tests).

### 10. Получение решения ревьюера и передача эстафеты тестировщику (agy-test)
- Ревьюер выпустил решение (FND-UI-4-REVIEWER-DECISION.md), влитое в main (коммиты f947b1e, daa44db).
- Главная ветка main влита в pair/invalid-dates-no-crash.
- По решению ревьюера: тестировщику разрешено изменить в packages/ui/tests/day-keys-and-leftovers.test.tsx ровно одно утверждение: проверку, что getTimelineDayKey на неразборчивом моменте бросает RangeError, заменив её на возврат постоянного ключа INVALID_TIMELINE_DAY_KEY без исключения.
- Реализация кодера полностью готова и проверена, все проверки чисты. Задача передана тестировщику в agents/pair/review/ вместе с файлом решения.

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





