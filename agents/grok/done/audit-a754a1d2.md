# Post-merge audit — grok — a754a1d2

- **Аналитик:** grok
- **Диапазон:** `22e7b0d94d443245a60caac626ba367e92e90d95..a754a1d207071c04b9580321e8e4fe9b06598456`
- **Короткий SHA:** `a754a1d2`
- **Merge tip:** a754a1d — Merge PR #384 `fix(api): снимать слой ядра и в начале прогона (FND-API-33)` (`grok/overlay-idempotent` → `main`); в диапазоне также PR #380 FND-API-31 (`pair3/construct-host`: `module-host-env.ts` + wiring в `startApi`) и docs/agents shuffle (не production-риск)
- **Объём diff (apps/):** `apps/api/scripts/test-isolation.sh`, `apps/api/src/index.ts`, `apps/api/src/module-host-env.ts` (new), `apps/api/src/server.ts`, `apps/api/tests/module-host-env.test.ts` (new); плюс agents inbox→done FND-API-31/33 и prior audit archive
- **Дата:** 2026-09-15 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO`; сверка `createModuleHost` / `startApi` wiring; scan diff на secret-like строки (без печати значений); сверка `.env.example` на MODULES_*

До собственных выводов audit-отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались. Prior grok audits — только как образец формата. Intent FND-API-31/33 — из task/done отчётов исполнителей и commit messages.

## Находки

### 1. `MODULES_CONFIG` / `MODULES_FILE` не задокументированы для операторов; пустой `MODULES_CONFIG` полностью затеняет `MODULES_FILE`

- **Суть:** Новый `resolveModuleHostFromEnvironment` читает `MODULES_CONFIG`, с недокументированным fallback на `MODULES_FILE`. JSDoc и тесты знают оба имени, но `apps/api/.env.example` не упоминает ни одного — оператор не видит, как включить хост. Если `MODULES_CONFIG` задан как `""` / whitespace (ключ присутствует), ветка `MODULES_FILE` не рассматривается: хост не создаётся, даже когда `MODULES_FILE` указывает на валидный манифест. Для «по умолчанию модулей нет» это fail-safe, но смешанный legacy/новый env даёт тихий no-host вместо явной ошибки.
- **Где:** `apps/api/src/module-host-env.ts:51-65` (precedence); `apps/api/.env.example` (отсутствие MODULES_*); тест fallback — `apps/api/tests/module-host-env.test.ts:135-148`
- **Сценарий:** В unit/k8s задали `MODULES_FILE=/etc/krona/modules.json` (ожидая fallback), параллельно пустой `MODULES_CONFIG=` из шаблона env — API стартует **без** moduleHost; маршруты модулей не обслуживаются, без `ModuleHostStartupError`.
- **Уверенность:** подтверждено
- **Severity:** низкая (не ослабляет RLS/auth; поведение по умолчанию «без модулей» соответствует FND-API-31; риск — DX/ops discoverability и тихий shadowing)

### 2. Относительный путь в `MODULES_CONFIG` резолвится от `process.cwd()`, не от файла приложения

- **Суть:** Если значение env — путь (не JSON, не начинается с `[`/`{`), файл читается как `resolve(process.cwd(), trimmed)`. При запуске под systemd/PM2/IDE с cwd ≠ `apps/api` (или ≠ WORKDIR образа) конфиг не находится → `ModuleHostStartupError` (fail-closed) либо читается чужой файл с тем же относительным именем.
- **Где:** `apps/api/src/module-host-env.ts:87-88`
- **Сценарий:** `MODULES_CONFIG=./config/modules.json`, сервис стартует с cwd `/`, read падает, процесс не поднимается; или cwd другой сервиса и подхватывается чужой JSON → fail на validate либо неверный набор moduleIds.
- **Уверенность:** подтверждено (код); эксплуатационный промах — подозрение до проверки unit-файлов деплоя вне этого diff
- **Severity:** низкая (fail-closed при отсутствии файла; абсолютный путь обходит проблему; не tenant/SQL)

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики, qty, `parseFloat` / `Number(...)` / `toFixed` на money-путях. `Number.parseInt` для `PORT` в `startApi` — pre-existing, не из этого изменения смысла.

### Изоляция арендаторов / RLS / SQL / секреты / XSS

- Diff не меняет SQL, RLS policies, tenant filters, HTML/UI.
- Module host по-прежнему только после session authenticate + permission gate на non-builtin routes; `createModuleHost` валидирует манифесты (не exec кода из JSON). Включение хоста из env **по умолчанию выключено** (unset/empty → `undefined`, сервер как раньше) — требование FND-API-31 соблюдено.
- Невалидный источник → `ModuleHostStartupError`, процесс не слушает порт (fail-closed); логируют field/reason/path/имя ошибки парсера, **не** тело конфига и не секреты.
- Scan diff: только тестовые фикстуры (`postgresql://postgres:postgres@127.0.0.1:5432/krona`, 32×`0` secrets) в `module-host-env.test.ts` — не production credentials. Значения секретов в отчёт не копируются.
- XSS / reflection / CSV formula — вне diff.

### FND-API-33 (overlay idempotent)

- `test-isolation.sh` теперь делает `rm -rf node_modules/@krona/core` сразу после `cd` по **явному** относительному пути (не по переменной) — закрывает prior grok finding (audit-22e7b0d9) про leftover overlay после kill -9. Trap EXIT cleanup сохранён. Улучшение локального DX; CI/Docker image path не регрессирует.

### Локали / хост

- Сообщения `ModuleHostStartupError` / structured JSON logs — операторский EN stderr, не UI locale keys. Зависимости от `LC_*` / `Intl` хоста нет. Русский только в JSDoc комментарии.

### Регрессии и вакуум

- `set -euo pipefail` в isolation script; early fail без env; нет `skip` / `it.fails` / `.only` в новых тестах.
- Пустой `catch` в `afterEach` только на cleanup `rmSync` temp dirs — не глотает assertion failures.
- Тесты покрывают: unset/empty/`[]`/empty file → undefined; inline JSON; file path; `MODULES_FILE` fallback; malformed JSON; missing file; object-not-array; invalid manifest; duplicates; `startApi` fail на битом конфиге; `startApi` с/без хоста.
- Heuristic «starts with `[`/`{` → JSON, иначе путь» — адекватна для ops-controlled env; краевой путь вида `{odd}/x.json` маловероятен.
- Agents-часть (FND-API-31/33 done, audit archive) — не production-код аудита.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-a754a1d2` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-a754a1d2.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) добавить `MODULES_CONFIG=` (и краткий комментарий: путь или JSON-массив; пусто = без модулей) в `apps/api/.env.example`; (2) задокументировать или убрать `MODULES_FILE` / не давать пустому `MODULES_CONFIG` тихо игнорировать `MODULES_FILE`; (3) в ops-доке рекомендовать абсолютный путь. Не блокеры merge |
| Prior | FND-API-31 включает сборку хоста из env с fail-closed — **задуманное улучшение**; FND-API-33 закрывает leftover overlay после kill -9 |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 2            | 0          |
