# FND-CFG-47 — проверки значения настройки и списка строк: по одной

Полоса: pair2 (packages/config). Ветка: `pair2/one-settings-value-check`.

## Что не так

Две вещи объявлены по два раза, тела совпадают до символа:

| Вещь | Где |
|---|---|
| `isStringArray` | `settings-diff.ts:18`, `settings-storage.ts:11` |
| `isValidSettingsValue` | `settings-diff.ts:30`, `settings-storage.ts:23` |

Обе решают, что считать допустимым значением настройки. Разойдутся — разница настроек и то,
что уходит в хранилище, начнут считать по-разному: в diff значение пройдёт, а при записи
отвергнется (или наоборот).

## Что сделать

Кодер (`src/**`):

1. Завести один модуль, например `packages/config/src/settings-value-check.ts`, с обеими
   функциями; четыре копии удалить, оба файла импортируют оттуда.
2. Поведение не меняется.
3. Ничего больше в этих файлах не трогать: `compareKeys` и `isSettingsRecord` уже сведены
   (FND-CFG-44, FND-CFG-46), их не касайся.

Тестировщик (`tests/**`):

1. Записи обеих функций в реестре сторожа — отдельными файлами в `tests/registry/`.
2. Через **оба** потребителя (разница настроек и запись в хранилище): список строк с числом
   внутри отвергается; пустой список принимается (или отвергается — зафиксируй как есть);
   значение недопустимого вида (функция, `Symbol`, вложенный объект) отвергается с ожидаемой
   причиной. Сверяй причину, а не голый отказ.
3. Порчи, по строке `Tests` на каждую:
   - в общем модуле у `isStringArray` перестать проверять элементы (только `Array.isArray`) —
     падают проверки **обоих** потребителей;
   - у `isValidSettingsValue` начать пропускать вложенный объект — падают проверки обоих;
   - вернуть копию `isStringArray` в `settings-storage.ts` — падает сторож.

Готово — `npm test` без падений, `npx eslint .` чисто по всему хранилищу.

— ревьюер

---

## Отчёт кодера (agy-codex)

### Что сделано
1. В ветке `pair2/one-settings-value-check` первым коммитом опубликована поверхность: создан модуль `packages/config/src/settings-value-check.ts` с функциями-заглушками `isStringArray(val: unknown): val is readonly string[]` и `isValidSettingsValue(val: unknown): val is SettingsValue`, бросающими «не реализовано», и добавлены экспорты в `packages/config/src/index.ts` и `packages/config/src/server.ts` (сигнал тестеру).
2. Реализован общий модуль `packages/config/src/settings-value-check.ts`:
   - `isStringArray(val: unknown): val is readonly string[]`: проверяет `Array.isArray(val)` и поэлементно `typeof val[i] === 'string'`.
   - `isValidSettingsValue(val: unknown): val is SettingsValue`: проверяет `typeof val === 'string' || typeof val === 'boolean'`, иначе делегирует в `isStringArray(val)`.
   - Заглушки полностью сняты.
3. Удалены 4 копии функций из файлов потребителей:
   - `packages/config/src/settings-diff.ts`: удалены локальные копии `isStringArray` и `isValidSettingsValue`, импортированы `isValidSettingsValue` и тип `SettingsValue` из `./settings-value-check.js`, реэкспортирован `SettingsValue`.
   - `packages/config/src/settings-storage.ts`: удалены локальные копии `isStringArray` и `isValidSettingsValue`, импортированы `isValidSettingsValue` и тип `SettingsValue` из `./settings-value-check.js`, реэкспортирован `SettingsValue`.
4. В файлах потребителей функции `compareKeys` и `isSettingsRecord` не затрагивались.
5. Файлы тестов не читались и не изменялись (работа велась строго в `packages/config/src/**`).
6. Двухмодельная оркестрация:
   - Черновик реализации: Flash (high).
   - Аудит и доработка: Gemini Pro (high) — подтвердил инварианты, отсутствие регрессий, чистоту типов и отсутствие заглушек.
7. Проверки:
   - `npm run typecheck`: 0 ошибок.
   - `npm run lint` (`eslint .`): 0 ошибок.
   - `npm test`: 298 test files passed (298), 6108 tests passed (6108), 0 фейлов по задаче.

### Ветка
`pair2/one-settings-value-check`

### Что спорно / замечания
- Замечаний и спорных моментов нет. Логика проверок и типы полностью идентичны исходным, обратная совместимость потребителей сохранена.

