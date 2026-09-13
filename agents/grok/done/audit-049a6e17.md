# Post-merge audit — grok — 049a6e17

- **Аналитик:** grok
- **Диапазон:** `1cfbe8994aff2ce38879e4cecf828f0d7a017409..049a6e173915fb1f16144e811b366c8c4f5860b6`
- **Короткий SHA:** `049a6e17`
- **Merge tip:** 049a6e1 — раздать pair-3 (FND-API-4) и pair-2 (FND-CFG-4) (#217); в диапазоне также влиты FND-API-3 (`buildModulePermissionRegistry`) и FND-CFG-3 (`diffSettingsValues`)
- **Объём diff:** `apps/api/src/module-permissions.ts` + тесты; `packages/config/src/settings-diff.ts` + экспорт + тесты; переносы задач pair2/pair3; VALIDATION-REPORT
- **Дата:** 2026-09-13 (UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO`; статический разбор тестов; `npm test`/`vitest` в worktree не стартовал (нет локального `vitest`/node_modules) — выводы по diff и статике

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Средняя — изоляция namespace прав только по последнему сегменту `moduleId` (squatting)

**Суть:** инвариант FND-API-3 задуман как защита от присвоения чужих прав: модуль `ru.krona.staff` может заявить `staff.*`, но не `core.*` / `billing.*`. Реализация берёт short name как **последний** сегмент reverse-DNS (`ru.krona.help.desk` → `desk`). Из-за этого любой другой `moduleId` с тем же листовым сегментом (например `ru.krona.evil.staff`) проходит namespace-check для префикса `staff.*`. Точное совпадение строки права режется `duplicate_permission`, но **свободные** права в чужом префиксе (ещё не заявленные «настоящим» модулем) или регистрация раньше легитимного модуля позволяют занять/перехватить пространство имён. Спека сама фиксирует last-segment правило — это дыра в заявленной цели изоляции, а не случайный баг реализации.
**Место:** `apps/api/src/module-permissions.ts` ~77–96 (`shortName` из `lastIndexOf('.')`, сравнение с первым сегментом permission); regex `MODULE_ID_RE` допускает ≥4 сегмента.
**Сценарий отказа:** в манифест попадает `ru.krona.partner.staff` с `staff.employee.delete`, пока `ru.krona.staff` ещё не заявил это право (или заявляет позже) → реестр принимает право «как staff», host/UI могут трактовать его как штатное право модуля staff; при порядке evil-first легитимный `staff.employee.read` получит `duplicate_permission`.
**Уверенность:** подтверждено (код + явное правило short name в задаче; regex многосегментных id)
**Severity:** средняя

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики. `diffSettingsValues` допускает только `string | boolean | string[]`; числа → `invalid_value`. В тестах явный кейс: минорные суммы сравниваются как строки без `Number`/`parseFloat`/`parseInt`/`toFixed`. В исходниках этих вызовов нет.

### Изоляция арендаторов / RLS / SQL / секреты / XSS

- SQL, RLS, tenant-scoped запросов, HTML/XSS-поверхностей в diff нет.
- `diffSettingsValues` по спеке не кладёт значения в change-set (только `key` + `change`) — путь аудита/событий без утечки SMTP/токенов; тесты проверяют отсутствие секретов в JSON результата и в ValidationError.
- `buildModulePermissionRegistry` не отражает сырой `moduleId`/permission в `details`/`message` при ошибках (тесты на non-reflection).
- Обе функции — чистые валидаторы/диффы; HTTP/`authorization.ts`/`server.ts` в diff не трогались (реестр ещё не смонтирован в runtime-путь).

### Локали / хост

- Сортировка ключей и permissions через `<`/`>`, без `localeCompare`; тесты на детерминизм и регистр (`Alpha` vs `alpha`). Зависимости от TZ/locale хоста в diff нет.

### Регрессии и вакуум

- В `module-permissions.test.ts` и `settings-diff.test.ts` нет `skip` / `it.fails` / `todo` / `xit` / `describe.skip` (статический разбор).
- Покрытие выглядит мутационно-чувствительным: namespace out-of-module, duplicate permission/moduleId, order-insensitive arrays, prototype-owned keys, secret non-reflection, money-as-string.
- Локальный прогон тестов в этом worktree не выполнен (нет установленного vitest); опираться на гейт мержа / статический разбор.

### Прочее по реализации (не дефект)

- Order-insensitive сравнение multiselect-массивов — **по спеке** FND-CFG-3 п.4, не регрессия.
- Пустой `permissions: []` у модуля — допустим по спеке.
- Prototype-safe чтение через `hasOwnProperty.call`; результаты `Object.freeze`.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-049a6e17` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-049a6e17.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | Ужесточить namespace: short name = весь суффикс после `ru.krona.` (например `help.desk` ↔ permissions `help.desk.*`), **или** запретить `moduleId` длиннее трёх сегментов, **или** резервировать leaf-сегмент уникально на весь реестр при первой регистрации модуля. Имеет смысл до FND-API-4 (`resolve-module-request`), пока реестр не в runtime. |
| Prior | n/a для этого диапазона |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 1            | 0          |
| низкая     | 0            | 0          |

Код приложения не менялся. PR не открывался.
