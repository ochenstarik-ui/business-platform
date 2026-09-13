# Post-merge audit — grok — 214cf5d1

- **Аналитик:** grok
- **Диапазон:** `3d94eaa9615f7baa22d18390f9c12942c77d93e2..214cf5d1d372d941d2d28cfb06dd136fe6da0ec6`
- **Короткий SHA:** `214cf5d1`
- **Merge tip:** 214cf5d1 — Merge pull request 'feat(admin): PlatformGeneratedSettings (FE-SHELL-1)' (#206) from codex/platform-generated-settings into main
- **Объём diff (код):** `apps/admin/src/platform/PlatformGeneratedSettings.tsx` (new), `PlatformGeneratedSettings.test.tsx` (new), re-export в `apps/admin/src/index.ts` (+ agents/codex done + VALIDATION-REPORT chore)
- **Дата:** 2026-09-12 (UTC+7)
- **Инструменты:** ручной разбор `git diff` по code path; node-проба `Number`/`inputValue` на bigint и значениях > `MAX_SAFE_INTEGER`; статический разбор тестов (skip/fails/only)

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Средняя — money/integer рендерятся через `<input type="number">` (IEEE / >2^53−1)

**Суть:** ветки `integer` и `money` в `GeneratedField` ставят `type="number"` + `step="1"`. HTML number input и JS `Number` живут в IEEE double: точность целых только до `Number.MAX_SAFE_INTEGER` (2^53−1). Платформенный контракт (docs/109 §2/§8, 07, 52 money → minor units / bigint) запрещает дробный/Number-путь для денег. `onChange` отдаёт `event.currentTarget.value` строкой (плюс), но браузер уже мог округлить value number-поля до записи в DOM. Node-проба: `Number('900719925474099255')` → `900719925474099200`.
**Место:** `apps/admin/src/platform/PlatformGeneratedSettings.tsx:157-168`
**Сценарий отказа:** schema с `type:'money'`, значение минорных единиц как длинная decimal-строка / bigint-диапазон → UI показывает/редактирует искажённую сумму; сохранение настроек модуля пишет неверные minor units.
**Уверенность:** подтверждено
**Severity:** средняя
**Follow-up:** для `money` (и bigint-capable `integer`) — `type="text"` + `inputMode="numeric"` (или pattern), без `type="number"`; держать value только как decimal string / bigint→string.

### 2. Средняя — `inputValue` отбрасывает `bigint` (пустое поле)

**Суть:** `inputValue` принимает только `string | number`. `typeof value === 'bigint'` падает в `''`. Контракт платформы для money — bigint minor units; если родитель прокинет `bigint` (или обёртку, не string), контрол money/integer/date покажет пустое значение при живых данных.
**Место:** `apps/admin/src/platform/PlatformGeneratedSettings.tsx:35-37` (+ вызовы `:164`, `:176`, `:187`, `:122`)
**Сценарий отказа:** `values.price = 1999n` (или API-декод в bigint) → input value `""` → пользователь «не видит» сумму / при blur/save перезаписывает пустым.
**Уверенность:** подтверждено (node-реплика `inputValue(900719925474099255n) === ''`)
**Severity:** средняя
**Follow-up:** `typeof value === 'bigint' ? value.toString() : …`; для money не принимать `number` (уже потерянная точность).

### 3. Низкая — тесты закрепляют `type="number"` и не ловят money-precision / money onChange

**Суть:** кейс «maps every field type…» ожидает `type="number"` на price; кейс с `price: '900719925474099255'` проверяет только SSR `renderToStaticMarkup` attribute (не браузерный number-парсинг). `onChange` покрыт для text/boolean/multiselect — **не** для money/integer/json/select/date. Нет `skip`/`it.fails`/`only`, но ожидания кодируют дефект №1 как норму и не страхуют денежный путь.
**Место:** `apps/admin/src/platform/PlatformGeneratedSettings.test.tsx:99-110`, `:113-132`, `:162-184`
**Сценарий отказа:** рефактор на text/bigint-safe input ломает «зелёный» тест, который требует number; регрессия округления money проходит CI.
**Уверенность:** подтверждено
**Severity:** низкая
**Follow-up:** assert text/numeric inputMode для money; browser-ish или valueAs-path тест на >MAX_SAFE_INTEGER; onChange для money/integer.

### 4. Низкая — захардкоженные EN chrome-строки без ключей локалей

**Суть:** UI-хром компонента: `"No settings"`, `"This module has no configurable settings."`, `"Minor units"`. По протоколу пост-мерж аудита строки интерфейса — ключами ru/en парно. Labels из schema — display-строки по примеру docs/109 §4 (как в аудите 3d94eaa9); здесь речь про **собственные** строки шелла, не поля схемы. В admin settings пока нет явного i18n-слоя — риск отложенной локализации.
**Место:** `PlatformGeneratedSettings.tsx:74`, `:205`
**Сценарий отказа:** ru-пользователь видит английский empty state / helper на money при полностью русской схеме модуля.
**Уверенность:** подозрение (контракт FE-SHELL-1 / наличие i18n admin в этом diff не специфицированы)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### XSS / reflection
- Labels, descriptions, errors, option labels — через React children (`{field.label}`, `{error}`, …), не `dangerouslySetInnerHTML`.
- `fieldId` санитизирует ключи в id (`[^a-zA-Z0-9_-]` → `-`).
- Ошибок с отражением сырого ввода в атрибуты вне value/controlled props нет.

### SQL / RLS / tenant / secrets
- Чистый UI-слой admin; SQL, RLS, tenant_id, sessions, секреты в code diff отсутствуют.
- Re-export в `apps/admin/src/index.ts` — без новой surface auth.

### Money — что сделано правильно
- Helper «Minor units» намекает на минорные единицы.
- `onChange` для money/integer передаёт **строку** с input, не `parseFloat`/`Number()`/`toFixed` в самом компоненте.
- Денежной арифметики / графиков в diff нет.

### Locales / host TZ
- Нет `toLocaleString` / `Date` парсинга host-локали в компоненте; date/datetime — passthrough строк в `type="date"` / `datetime-local` (интерпретация TZ остаётся на родителе/бэке).

### Регрессии / vacuum
- В новом test-файле нет `skip` / `it.fails` / `xit` / `.only` / `describe.skip` (статика).
- `findGeneratedField` глотает `catch` при обходе дерева — поисковый паттерн, не маскировка ассерта.
- Пробелы покрытия — см. находку 3.

### Прочее
- Imports в конце файла — ESM hoist; runtime ок, стиль странный, не дефект поведения.
- `json` onChange всегда отдаёт string с textarea, тогда как initial value может быть object (`jsonValue` stringify) — смена типа после первого edit; контракт родителя, не security. Подозрение на DX, в severity не поднимал.

## Handoff

- Branch: `grok/audit-214cf5d1` (report only; no pull request)
- Path: `agents/grok/done/audit-214cf5d1.md`
- App code unchanged by this audit
- Follow-up: (1) money/integer без `type="number"`; (2) `inputValue` + bigint / запрет number на money; (3) тесты на precision + money onChange; (4) i18n keys для chrome-строк шелла

## Summary

- critical confirmed/suspicion: 0/0
- high confirmed/suspicion: 0/0
- medium confirmed/suspicion: 2/0
- low confirmed/suspicion: 1/1
