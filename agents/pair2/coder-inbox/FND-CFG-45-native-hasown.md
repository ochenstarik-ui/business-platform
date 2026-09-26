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
