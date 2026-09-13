# Post-merge audit — grok — c542111e

- **Аналитик:** grok
- **Диапазон:** `7c7ae62bf9d7d66dea0ff7e82ad16415e1ae05d6..c542111e46203a4e073836d38798c724c7429b4e`
- **Короткий SHA:** `c542111e`
- **Merge tip:** c542111e — feat(config) extractSettingsDefaults / applySettingsDefaults (FND-CFG-5, #224) + feat(api) toModuleHttpResponse (FND-API-5, #223)
- **Объём diff:** `apps/api/src/module-http.ts`, `apps/api/tests/module-http.test.ts`, `packages/config/src/settings-defaults.ts`, `packages/config/src/settings-values.ts` (empty optional date/datetime), `packages/config/src/index.ts`, `packages/config/tests/settings-defaults.test.ts`, agents pair2/pair3 done-переносы
- **Дата:** 2026-09-13 (UTC+7)
- **Инструменты:** ручной разбор `git diff FROM..TO`; semgrep OSS (`--config=auto`) по новым/изменённым src — без находок; `npm test` не запускался (нет `node_modules` в worktree) — выводы по тестам статические

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Низкая — правка `validateSettingsValues` для пустой строки у optional date/datetime без юнит-пина в `settings-values.test.ts`

**Суть:** в этом merge `packages/config/src/settings-values.ts` ослаблен: optional `date`/`datetime` принимают пустую строку (нужно, чтобы defaults давали допустимые стартовые значения и проходили сквозную проверку FND-CFG-5). В `settings-values.test.ts` блок Type: date/datetime по-прежнему только `required: true`, где пустая строка → `invalid_value`. Явного теста «optional date/datetime + пустая строка → ok» (аналог optional text) нет. Сквозной safety net есть в `settings-defaults.test.ts` Requirement 8, но регрессия именно контракта FND-CFG-2 может не быть видна, если трогать только suite values без defaults.
**Место:** `packages/config/src/settings-values.ts` ~146–180; `packages/config/tests/settings-values.test.ts` ~318–368 (только required)
**Сценарий отказа:** откат/сужение ветки optional empty в values при зелёном `settings-values` suite; либо рассинхрон документации контракта date vs фактическое поведение.
**Уверенность:** подтверждено (diff values есть; unit-пина optional empty date нет; integration в defaults есть)
**Severity:** низкая

### 2. Низкая — граница задачи FND-CFG-5 нарушена (изменён `settings-values.ts`)

**Суть:** спецификация FND-CFG-5 явно запрещала трогать `settings-values.ts` («НЕ менять»). В merge всё же есть `fix(config): allow empty string for optional date and datetime`. Правка **обоснована**: без неё defaults для optional date/datetime не проходят `validateSettingsValues`, и обязательный сквозной тест Requirement 8 падает. JSDoc/файл-комментарий у values всё ещё описывает date как «только regex», без исключения empty optional.
**Место:** `packages/config/src/settings-values.ts`; задача `agents/pair2/done/FND-CFG-5-settings-defaults.md` §Границы / §«НЕ менять»
**Сценарий отказа:** процессный — ревьюер мог ожидать отдельную мини-задачу на FND-CFG-2; риск рассинхрона документации контракта values vs код.
**Уверенность:** подтверждено (запрет в задаче + diff values + устаревший комментарий)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### FND-API-5 `toModuleHttpResponse` (безопасность перечисления модулей)

- `forbidden` → ровно `404` + `{ status: 'not_found' }`, неотличимо от `not_found` (спека и тесты Requirement 4, deep equal).
- `unavailable` → `503` + `{ status: 'module_unavailable' }` **без** `moduleId` в body (утечка lifecycle по коду — по спеке намеренно; идентификатор модуля не отражается).
- Fail-closed на неизвестный `kind`; prototype-safe `hasOwn`; результат/`body` freeze; ошибки без reflection ввода.
- XSS/SQL/секретов в diff нет — чистый маппер решения host → HTTP outcome.

### FND-CFG-5 defaults / деньги

- `integer`/`money` defaults — строки `'0'`, не `number`; в `settings-defaults.ts` нет `parseFloat` / `parseInt` / `toFixed` / Number-арифметики по суммам.
- Сквозной тест: `applySettingsDefaults(allOptional, {})` принимается `validateSettingsValues`; required text/date честно опускаются → `reason: 'required'`.
- Prototype-safety: unsafe keys, `__proto__`, freeze через `defineProperty`, sorted keys через `<`/`>` (не `localeCompare`).
- `applySettingsDefaults` сохраняет provided «как есть» без type-check — **по спеке** (§4); валидация остаётся на `validateSettingsValues`.

### Изоляция / SQL / RLS / секреты / XSS / локали

- В code diff нет SQL, RLS, tenant-boundary, UI-строк локалей, секретов в логах/ошибках (тест на non-reflection secret в defaults есть).
- Browser entry `index.browser.ts` settings-defaults не экспортирует (server-only соблюдён).

### Регрессии и вакуум

- В новых тестах `module-http.test.ts` / `settings-defaults.test.ts` нет `skip` / `it.fails` / `xit` / `todo` (статический разбор).
- Мутационно-чувствительные проверки forbidden≠403 и absence of moduleId в body присутствуют.
- Зазор покрытия — см. находку 1 (values unit), не вакуум assert'ов в новых suites.

### semgrep

- semgrep auto по `module-http.ts`, `settings-defaults.ts`, `settings-values.ts` — без находок.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-c542111e` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-c542111e.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) добавить в `settings-values.test.ts` явные кейсы optional date/datetime empty → ok (зеркало optional text); (2) обновить JSDoc/комментарий контракта date в values; (3) зафиксировать исключение границы FND-CFG-5 в triage как accepted deviation |
| Prior | n/a для этого SHA |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 2            | 0          |

Код приложения не менялся. PR не открывался.
