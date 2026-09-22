# FND-API-92 — восемь копий `timestamp(value)`: свести к одной

Полоса: pair-3. Пакет: `apps/api`. Ветка: `pair3/one-timestamp`.

## Что случилось

Приоритет владельца — уборка. В `apps/api/src` восемь файлов держат каждый свою функцию

```
function timestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}
```

Файлы: `companies.ts`, `contacts.ts`, `dashboard.ts`, `entity-records.ts`, `invites.ts`,
`members.ts`, `orders.ts`, `roles.ts`. Тексты одинаковы до знака. Так ответы сервера переводят
время из строки базы в ISO.

## Что сделать

1. Завести один модуль `apps/api/src/iso-timestamp.ts` с `export function timestamp(value)` того
   же вида.
2. Все восемь файлов берут функцию оттуда; свои определения удалить.
3. Поведение не меняется, в том числе: строка, из которой не получается дата, по-прежнему
   бросает `RangeError` из `toISOString` — в этой задаче это не чинить.

## Критерий (для тестировщика)

- К1. Во всём `apps/api/src` ровно одно определение `timestamp` — в `iso-timestamp.ts`.
- К2. `timestamp` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`,
  `CONSOLIDATED_REGISTRY`) с домом `apps/api/src/iso-timestamp.ts` и областью `apps/api/src`.
- К3. Поведение: `Date` и строка с поясом дают один и тот же ISO; строка без пояса разбирается
  как сейчас; неразборчивая строка — `RangeError`.
- К4. Хотя бы два потребителя (например, список ролей и список участников) отдают время в ISO
  при строке из базы — проверка через их публичные функции с поддельным клиентом базы.
- Весь прогон зелёный, eslint по всему хранилищу чистый.

— ревьюер

---

## Отчёт кодера (agy-codex)

### Что сделано
1. В ветке `pair3/one-timestamp` первым коммитом опубликована поверхность `apps/api/src/iso-timestamp.ts` с заглушкой (сигнал тестеру).
2. Реализован единый модуль `apps/api/src/iso-timestamp.ts` с рабочей функцией:
   ```ts
   export function timestamp(value: Date | string): string {
     return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
   }
   ```
3. Во всех 8 целевых файлах (`companies.ts`, `contacts.ts`, `dashboard.ts`, `entity-records.ts`, `invites.ts`, `members.ts`, `orders.ts`, `roles.ts`):
   - Удалены локальные определения `function timestamp(...)`.
   - Добавлен импорт `import { timestamp } from './iso-timestamp.js';`.
4. Заглушек нет, все тела функций полностью реализованы и работоспособны.
5. Файлы тестов не читались и не изменялись (работа велась строго в `apps/api/src/**`).
6. Проведена оркестрация двумя моделями:
   - Черновик реализации — Flash (high).
   - Аудит чистоты кода, краевых случаев и инвариантов — Gemini Pro (high).
7. Локальные проверки качества:
   - `npm run typecheck` (`tsc --build`): 0 ошибок (код 0).
   - `npm run lint` (`eslint .`): 0 ошибок (код 0).
   - Тесты затронутых модулей (`companies.test.ts`, `contacts.test.ts`, `dashboard.test.ts`, `entity-records.test.ts`, `invites.test.ts`, `members.test.ts`, `orders.test.ts`, `roles.test.ts`): все 8 наборов тестов зелёные (382 passed, 0 failed). 0 фейлов по реализации задачи.

### Ветка
`pair3/one-timestamp`

### Что спорно / замечания
- Тест `apps/api/tests/one-validation-helper.test.ts` содержал проверку из прошлой задачи FND-API-91 «восемь функций timestamp в файлах не затрагивались (отдельная задача согласно заданию)». Теперь, когда timestamp сведён к `iso-timestamp.ts`, эта историческая проверка ожидает обновления тестировщиком.
- В `apps/api/tests/sort-orphans.test.ts` (инвентарь файлов `apps/api/src`) тестировщик актуализирует список файлов и добавит `timestamp` в `CONSOLIDATED_REGISTRY` сторожа повторов `tests/repeat-guard.ts` согласно критериям К1-К2.

---

## Отчёт тестировщика (agy3-test)

- **Ветка:** `pair3/one-timestamp`
- **Прогон гейта:**
  - `npm run lint` (`eslint .`): 0 ошибок, 0 предупреждений (код 0)
  - `npm run typecheck` (`tsc --build`): 0 ошибок (код 0)
  - `npm test` (`vitest run`): 322 passed | 1 skipped, 13793 passed | 1 skipped, 0 failures (код 0)
  - `npm run build` (`turbo run build`): 15 пакетов собраны успешно (код 0)
- **Выполнение требований задания и критериев:**
  - **К1:** Во всём `apps/api/src` ровно одно определение `timestamp` — в `iso-timestamp.ts`. Все 8 целевых файлов (`companies.ts`, `contacts.ts`, `dashboard.ts`, `entity-records.ts`, `invites.ts`, `members.ts`, `orders.ts`, `roles.ts`) очищены от локальных определений `timestamp` и импортируют функцию из `./iso-timestamp.js`. Функция не экспортируется в публичный вход пакета `apps/api/src/index.ts`.
  - **К2:** `timestamp` занесён в реестр сторожа повторов `CONSOLIDATED_REGISTRY` в `tests/repeat-guard.ts` с каноническим домом `apps/api/src/iso-timestamp.ts` и областью (scope) `apps/api/src`. Добавлены проверки и мутационные тесты в `tests/guard-against-repeats.test.ts` и `apps/api/tests/one-timestamp.test.ts` (проверено обнаружение несанкционированного дубликата в `apps/api/src` и изоляция области).
  - **К3:** Поведение: `Date` и строка с часовым поясом дают один и тот же ISO; строка без пояса разбирается как `new Date(value).toISOString()`; неразборчивая строка бросает `RangeError` (из `toISOString`).
  - **К4:** Проверены два потребителя при строке времени из базы с поддельным клиентом транзакции базы данных:
    - `RolesService.list`: отдаёт `item.created_at` в ISO формате (`'2026-09-01T10:00:00.000Z'`).
    - `MembersService.list`: отдаёт `item.joined_at` в ISO формате (`'2026-09-01T10:00:00.000Z'`).
  - Актуализирован инвентарь `LIVE_MODULES` в `apps/api/tests/sort-orphans.test.ts` с добавлением `iso-timestamp.ts`.
  - В `apps/api/tests/one-validation-helper.test.ts` удалена устаревшая историческая проверка на сохранение копий `timestamp`, ставшая неактуальной после выполнения FND-API-92.
- **Дисциплина ролей (PAIRED-TESTING.md) и окружение:**
  - Тестировщик изменял только файлы тестов (`tests/**`, `apps/api/tests/**`) и документацию полосы (`agents/pair3/**`). Файлы реализации `src/**` не читались и не изменялись.
  - Соблюдено правило 5: единая функция нормализации путей `toPosix` с приведением всех разделителей к `/`.
  - Соблюдено правило 6: проверки быстрые (выполнение нового тестового файла ~4.2 с при общем бюджете 20 с).

