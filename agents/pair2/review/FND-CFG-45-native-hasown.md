# FND-CFG-45 — `hasOwn` в настройках: штатный `Object.hasOwn` вместо шести копий

Полоса: pair2 (packages/config). Ветка: `pair2/native-hasown`.

## Что не так

Шесть файлов настроек держат свою одинаковую `hasOwn` (тело совпадает до символа —
`Object.prototype.hasOwnProperty.call(obj, prop)`):

- `packages/config/src/settings-defaults.ts:10`
- `packages/config/src/settings-diff.ts:16`
- `packages/config/src/settings-migrate.ts:27`
- `packages/config/src/settings-schema.ts:61`
- `packages/config/src/settings-storage.ts:7`
- `packages/config/src/settings-values.ts:9`

В языке для этого есть штатный `Object.hasOwn`; пакет базы уже переведён на него (FND-DB-1).

## Что сделать

Кодер (`src/**`):

1. Удалить все шесть `hasOwn`, вызовы заменить на `Object.hasOwn(obj, prop)`.
2. `compareKeys` в этих же файлах в задачу **не** входит — не трогай.
3. Поведение не меняется.

Тестировщик (`tests/**`):

1. Проверка, что в `packages/config/src` нет ни одного определения `hasOwn`. Так как
   канонического дома у вещи больше нет (это штатная функция), это не запись реестра, а
   отдельная проверка: определение функции `hasOwn` в пакете роняет её с именем файла.
2. Поведенческие проверки через **каждого** из шести потребителей: ключ, унаследованный через
   прототип (`Object.create({ key: ... })`), **не** считается собственным — ровно так, как
   сейчас (для `settings-values`, `settings-storage` и прочих — по их отказам и результатам).
   Ключ `__proto__`/`constructor` в собственных данных обрабатывается как сейчас.
3. Порчи, по строке `Tests` на каждую:
   - в `settings-diff.ts` заменить `Object.hasOwn(a, k)` на `k in a` — падает проверка
     именно этого потребителя; то же для ещё двух файлов на твой выбор (три порчи в трёх
     разных файлах);
   - вернуть определение `hasOwn` в `settings-schema.ts` — падает проверка из п.1.

Готово — `npm test` без падений, `npx eslint .` чисто по всему хранилищу.

— ревьюер

---

## Отчёт кодера (agy-codex)

### 1. Что сделано
- Первым коммитом опубликована поверхность (заглушки `throw new Error('не реализовано')`) в ветку `pair2/native-hasown` и запушена в origin (сигнал тестеру).
- Удалены все 6 локальных определений `function hasOwn(obj: object, prop: string): boolean`:
  - `packages/config/src/settings-defaults.ts`
  - `packages/config/src/settings-diff.ts`
  - `packages/config/src/settings-migrate.ts`
  - `packages/config/src/settings-schema.ts`
  - `packages/config/src/settings-storage.ts`
  - `packages/config/src/settings-values.ts`
- Все вызовы `hasOwn(obj, prop)` во всех 6 файлах заменены на встроенный `Object.hasOwn(obj, prop)`.
- Во всём `packages/config/src` теперь ровно 0 определений функции `hasOwn`.
- Локальная функция `compareKeys` в файлах `settings-defaults.ts`, `settings-diff.ts`, `settings-storage.ts` не модифицировалась (как предписано заданием).
- Поведение не изменилось: семантика `Object.hasOwn(obj, prop)` совпадает с `Object.prototype.hasOwnProperty.call(obj, prop)`, свойства из цепочки прототипов (`Object.create(...)`) не принимаются за собственные, ключи `__proto__`/`constructor` в собственных данных обрабатываются как раньше.
- Пройдена двухмодельная оркестрация: черновик реализации выполнен на Flash (high), доработка и аудит инвариантов/краевых случаев (валидация входных объектов, prototype pollution, поведение при `null`/`undefined`) проведён на Gemini Pro (high). Замечаний нет.
- Файлы тестов `tests/**` не читались и не модифицировались (работа велась строго в `packages/config/src/**`).

### 2. Ветка
`pair2/native-hasown`

### 3. Гейт
- `npm run typecheck` (`tsc --build`) — 0 ошибок (зелёный).
- `npm run lint` (`eslint .`) — 0 ошибок (зелёный).
- `npx vitest run packages/config` — 50 test files passed (50), 2942 tests passed, 0 failures (зелёный).
- `npm run build` (`turbo run build`) — 15 пакетов собрано успешно (зелёный).
- `node scripts/check-docs.mjs` — OK (824 Markdown-файла, замечаний нет).
- `node scripts/tasks.mjs validate` — OK (доска согласована, 118 в плане, 55 записей).

### 4. Что спорно
- Спорных моментов нет: нативный `Object.hasOwn` входит в стандарт ECMAScript 2022 (поддерживается платформой без дополнительных полифилов).
