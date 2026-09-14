# Post-merge audit — grok — ed4bc2fe

- **Аналитик:** grok
- **Диапазон:** `b1ae49326a0667df012fdd0998c5e08a48c90989..ed4bc2feb8f94cc69bebab9f2e8b4e8649e9f46d`
- **Короткий SHA:** `ed4bc2fe`
- **Merge tip:** ed4bc2f — chore FND-CFG-7 (#255) + audit findings dispatch (#254) + feat diffBlockManifests FND-CTR-5 (#253) + audit archive / FE-SEC-1 (#252)
- **Объём diff (код):** `packages/contracts` — `manifest-diff.ts` + экспорт + `manifest-diff.test.ts` (656 строк). Остальное — архив отчётов панели, inbox-задачи (FE-SEC-1, FND-CTR-6, FND-API-11, замечание FND-CFG-7), VALIDATION-REPORT.
- **Дата:** 2026-09-14 (UTC+7)
- **Инструменты:** ручной разбор `git diff` диапазона; semgrep OSS (`--config=auto`) по `packages/contracts/src/manifest-diff.ts` — без находок; `npm test` / vitest в worktree недоступны (пакет не установлен) — статический разбор тестов

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Низкая — нестроковые `apiPrefix` / `version` молча становятся `''` и искажают diff

**Суть:** `diffBlockManifests` после `validateBlockManifest` читает `version` и `apiPrefix` через `getOwnString`, который для любого не-string собственного значения возвращает пустую строку. `validateBlockManifest` эти поля по типу не проверяет (`apiPrefix` даже не входит в готовящийся FND-CTR-6 — там `version`, но не префикс). Итог: битый/вредоносный манифест проходит валидацию, а diff врёт.
**Место:** `packages/contracts/src/manifest-diff.ts` ~34–42, ~147–155, ~159–162; `packages/contracts/src/validate-manifest.ts` (нет проверок `apiPrefix`/`version`)
**Сценарий отказа:**
1. prev с `apiPrefix: '/api/v1'`, next с `apiPrefix: 42` → `apiPrefixChanged = {from:'/api/v1', to:''}`, `hasBreakingRemovals=true` (выглядит как снятие префикса, хотя поле «есть», но другого типа).
2. оба манифеста с числовым/объектным `apiPrefix` (разные значения) → оба читаются как `''`, `apiPrefixChanged=null` — смена префикса **скрыта**.
3. то же для `version`: нестроковые версии дают `fromVersion`/`toVersion` `''` и маскируют bump.
**Уверенность:** подтверждено (код `getOwnString` + отсутствие type-check в validate; воспроизведено минимальным сниппетом)
**Severity:** низкая (контрактный слой; эксплуатация требует уже недоверенный манифест, прошедший дырявый validate — частично пересекается с FND-CTR-6 по `version`, **дыра по `apiPrefix` останется** после FND-CTR-6 как написано)

## Проверенные области — чисто / закрыто

### Деньги / bigint

- Денежных путей в diff нет. `number` / `parseFloat` / `toFixed` по суммам отсутствуют. Сравнение списков — строки + `Set` + `<`/`>`.

### Изоляция / SQL / RLS / секреты / XSS

- Чистый contracts-пакет: SQL/RLS/tenant/XSS не затрагиваются.
- Ошибки валидации: `{field, reason}` без отражения входа (`invalid_manifest` / `module_mismatch`) — тесты фиксируют, что в `details` только `field`/`reason`.
- Секретов в code-diff нет; примеры `api_token` в agents-задачах — учебные, не credentials.

### Локали / TZ

- Сортировка `added`/`removed` через `compareAsc` (`<`/`>`), тест на порядок без `localeCompare`. Зависимости от пояса/локали хоста нет.

### FND-CTR-5 — соответствие спеке

- Оба входа через `validateBlockManifest`; mismatch `id` → `module_mismatch`.
- Списки: permissions / entities / eventsEmitted / eventsConsumed / dependencies; отсутствие optional → пустой список; дедуп через `Set`; deep `Object.freeze`; вход не мутируется; prototype-safe `hasOwnProperty`.
- `requiresReconsent` ⇔ `permissions.added.length > 0`.
- `hasBreakingRemovals` ⇔ permissions.removed ∨ entities.removed ∨ `apiPrefixChanged !== null`; удаление events/dependencies ломающим не считается — как в §8 задачи (в т.ч. появление apiPrefix тоже ломающее — по спеке и тесту).
- Экспорт из `index.ts` полный. `ManifestChangeKind` экспортирован по поверхности задачи, в рантайме не используется — ок.

### Регрессии и вакуум

- В `manifest-diff.test.ts` нет `skip` / `it.fails` / `todo` / `xit` / пустых catch (статический разбор).
- Покрытие: invalid prev/next, module_mismatch, дубликаты, locale-stable sort, apiPrefix появление/исчезновение/смена, identity case, freeze, prototype pollution, no-throw на экзотических входах — выглядит плотным, не вакуумным.
- Agents chore / архив отчётов / inbox (FE-SEC-1, FND-CTR-6, FND-API-11, CFG-7) — вне code-risk поверхности этого аудита.

### semgrep

- `--config=auto` по `packages/contracts/src/manifest-diff.ts` — чисто (exit 0).

### Связь с уже поставленными задачами

- Пустые/пробельные строки в permissions/entities и слабая проверка optional-полей validate — уже в `FND-CTR-6` (inbox). Новая поверхность `diffBlockManifests` наследует это: пробельное право может попасть в `permissions.added` и поднять `requiresReconsent`. Отдельной находкой не дублирую; **дополнительно** к FND-CTR-6 стоит явно добавить type-check для `apiPrefix` (см. находку 1).

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-ed4bc2fe` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-ed4bc2fe.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) в FND-CTR-6 или отдельной задачей: `apiPrefix`, если задан — непустая строка (как `version`); (2) в `diffBlockManifests` при не-string own `apiPrefix`/`version` — `err` с reason вроде `invalid_type`, а не тихий `''` |
| Prior | нет открытых prior по этому SHA от grok |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 1            | 0          |

Код приложения не менялся. PR не открывался.
