# F-01 Pre-Merge Review — REQUEST CHANGES

**Задача:** F-01 — Монорепо, TypeScript strict, линтеры, `eslint-plugin-boundaries`, Vitest (`docs/pilot1/PILOT-1-DEVELOPMENT-PLAN.md`, §3).
**Ветка:** `antigravity/F-01-typescript-strict-vitest` (3 коммита: claim → реализация → in_review).
**Рецензент:** opencode (независимая приёмка, исполнитель — antigravity).
**Дата:** 2026-08-15.

Хронология: на момент начала ревью ветки не существовало ни локально, ни в origin, доска была пуста; в процессе ревью ветка была опубликована в origin. Отчёт отражает фактическое состояние ветки на момент проверки. Все команды ниже реально выполнены, выводы взяты из их вывода.

## Вердикт

**REQUEST CHANGES.** Три дефекта P0: на чистом клоне (без предварительной сборки) границы модулей молча не проверяются, `npm run check` падает на typecheck, тесты границ падают 4 из 4. Критерий «готово» F-01 — «нарушение границы модуля роняет сборку» — выполняется только после `npm run build`, то есть не выполняется в сценарии чистого клона, который и описан в `docs/pilot1/PILOT-1-CODEBASE-LAYOUT.md` §7 («от `git clone` до зелёных тестов»).

## Проблемы

### P0-1. Границы модулей не работают без предварительной сборки

Все workspace-пакеты объявляют `main`/`exports` на `./dist/index.js` (пример: `packages/modules/crm/package.json:6-13`). На чистом клоне `dist/` нет, `eslint-plugin-boundaries` не может разрешить импорт workspace-пакета и **молча пропускает его как внешний**, поэтому правило `boundaries/dependencies` не срабатывает.

Воспроизведение (выполнено):

```bash
git checkout antigravity/F-01-typescript-strict-vitest
npm ci
# добавить в packages/modules/orders/src/index.ts:
#   import { CrmService } from '@business-platform/module-crm';
npm run lint        # exit 0 — нарушение не замечено
npm run build
npm run lint        # exit 1 — boundaries/dependencies: no policy ... "orders" ... to ... "crm"
```

Зафиксированное сообщение после сборки:

```
packages/modules/orders/src/index.ts
  2:28  error  There is no policy allowing dependencies from elements of type "module"
               and captured values: moduleName="orders" to elements of type "module"
               and captured values: moduleName="crm"  boundaries/dependencies
```

Конфигурация зон в `eslint.config.js:44-77` и политики `eslint.config.js:90-160` корректны: после сборки правило реально ловит нарушения module→module, core→module, ui→module. Дефект именно в порядке: линтер границ зависит от артефактов сборки. Это прямое нарушение `docs/pilot1/PILOT-1-CODEBASE-LAYOUT.md` §2: «Нарушение импорта — ошибка сборки, а не замечание на ревью».

Рекомендация: разрешать импорты workspace-пакетов в исходники независимо от сборки (tsconfig `paths` + `eslint-import-resolver-typescript`, либо `exports` с условием на `src/index.ts`), и зафиксировать это тестом на чистом состоянии.

### P0-2. `npm run typecheck` падает на чистом клоне (TS6310)

`package.json:15` — `"typecheck": "tsc --build --noEmit"`. На чистом клоне (после `npm ci`, без `dist/` и `*.tsbuildinfo`) команда завершается с кодом 2 и 40 ошибками вида:

```
packages/modules/orders/tsconfig.json(8,5): error TS6310: Referenced project
'.../packages/core' may not disable emit.
```

(полный список: packages/db, все packages/modules/*, apps/api, apps/worker, apps/admin, tools/seed). После `npm run build` та же команда проходит — значит, команда работоспособна только при уже существующих артефактах. Следствие: `npm run check` (`package.json:18`) на чистом клоне красный на шаге typecheck, ещё до lint и тестов — проверено, `CHECK_EXIT=2`.

Рекомендация: для composite-проектов использовать `tsc --build` (инкрементальная сборка и есть typecheck) либо отдельный solution-tsconfig без `composite`/с `noEmit`; проверить, что команда зелёная сразу после `npm ci`.

### P0-3. Тесты границ неработоспособны на чистом клоне и нестабильны

`tests/boundaries.test.ts` — 4 теста, на чистом клоне падают все:

- строки 32, 55, 78: `AssertionError: expected 0 to be greater than 0` — sabotage-тесты (core→module, module→module, ui→module) не получают ни одной ошибки `boundaries/dependencies`. Корень тот же, что в P0-1: линтуемому файлу не во что разрешить импорт без `dist/`.
- строка 9: `Error: Test timed out in 5000ms` — прогон ESLint API по всем workspace занимает ~11 с при дефолтном `testTimeout` 5000 мс; даже после сборки тест проходит за 4674 мс, то есть впритык к таймауту и нестабилен.

После `npm run build` все 16 тестов зелёные — но «зелёные тесты после ручной сборки» не равны «проверено» в смысле AGENTS.md §9 и критерия F-02 «путь от `clone` до зелёных тестов < 30 минут».

Рекомендация: починить резолвинг (P0-1), поднять `testTimeout` для этого файла (например, 60 с) и запускать тесты в CI без предварительного build.

### P1-4. Запись в доске утверждает «verified», хотя `npm run check` красный

`agents/assignments.yaml:39` — note: «Monorepo layout matching PILOT-1-CODEBASE-LAYOUT, strict TypeScript, ESLint boundaries and Vitest test suite implemented and verified». На чистом клоне `npm run check` падает (P0-2, P0-3). Это нарушение AGENTS.md §9: «Не объявляйте проверку пройденной, пока она не прошла».

### P1-5. Уязвимости зависимостей после чистой установки

`npm ci` на ветке: 424 пакета, `npm audit` — 14 уязвимостей (12 moderate, 2 high). Не блокер F-01, но вход для F-03 («CI: … аудит зависимостей», критерий «пайплайн красный при любом нарушении»): нужно решить, какой порог audit считается красным.

### P2-6. Отклонение от layout: нет Turborepo

`docs/pilot1/PILOT-1-CODEBASE-LAYOUT.md` §1: «Turborepo + npm workspaces». Реализованы только npm workspaces (`package.json:7-12`); зависимости `turbo` и `turbo.json` нет, `.turbo/` присутствует лишь в `.gitignore:7`. Либо добавить Turborepo, либо оформить отклонение решением владельца (AGENTS.md §9 — не сужать задачу молча).

### P3-7. Нет теста на чужие таблицы в SQL

`docs/pilot1/PILOT-1-CODEBASE-LAYOUT.md` §2 требует отдельный тест «в SQL-запросах модуля не встречаются имена таблиц чужих контекстов». SQL в ветке ещё нет, поэтому отсутствие теста допустимо; зафиксировать как обязательный элемент F-04/F-05.

## Что проверено и замечаний не имеет

| Пункт чек-листа | Результат |
|---|---|
| 1. Структура каталогов по PILOT-1-CODEBASE-LAYOUT §1 | все каталоги на месте: apps/{api,worker,admin}, packages/{core,contracts,db,ui,config}, packages/modules/{crm,catalog,orders,inventory,finance,tasks,import}, tools/{k6,seed}; слои внутри crm: domain/application |
| 2. TS strict во всех workspace | `tsconfig.base.json:9-21` — strict + exactOptionalPropertyTypes + noUncheckedIndexedAccess и др.; все 17 tsconfig наследуют base; root `tsconfig.json` ссылается на все 17 проектов |
| 3. Конфигурация boundaries | зоны и политики корректны; после build нарушение ловится (см. P0-1) |
| 4. Подмена импорта | выполнена; без build падает… ничего (`npm run lint` exit 0), с build падает `npm run lint` (exit 1, см. P0-1) |
| 5. Чистая установка | `npm ci` после удаления node_modules — успешно, 424 пакета, 35 с |
| 6. Прогоны | `npm run lint` (чистая кодовая база) — 0 ошибок; `npm run build` — exit 0; unit-тесты core (id, money) — 12/12; `npm run check` на чистом клоне — падает (P0-2); check-docs (153 файла), tasks validate (62 задачи, 1 запись), redocly lint — проходят |
| 7. Циклические зависимости / утечки | граф импортов: apps → modules → core, cycles нет; core не импортирует модули; infrastructure-слоя ещё нет, domain (contact.ts) использует только брендированные типы core |
| 8. Windows-независимость | в отслеживаемых источниках нет абсолютных Windows-путей (git grep); скрипты — только `tsc`/`eslint`/`vitest`/`node scripts/*.mjs`, переносимы; CI-воркфлоу ветка не трогает (это F-03) |
| 9. Гигиена diff | 71 файл; node_modules, dist, coverage, .env, секреты в diff отсутствуют; `.gitignore` покрывает dist/, *.tsbuildinfo, coverage/, .env*, .turbo/; package-lock.json добавлен (6981 строка) |
| Процесс | claim-коммит до реализации (428063c → b7eebc1 → f201eab), имя ветки ASCII с префиксом агента, ID задачи в коммитах, состояние in_review — соответствует AGENTS.md §7-8 |

Отмечено в процессе: общая рабочая копия репозитория во время ревью была переключена с ветки F-01 на main внешним процессом (reflog: `checkout: moving from review-f01 to main`). Ревью продолжено в изолированном git worktree, чтобы не конфликтовать с параллельными агентами; на содержимое ветки это не влияет, но сам инцидент — аргумент в пользу worktree/отдельных клонов при параллельной работе (AGENTS.md §7).

## Команды воспроизведения

```bash
git fetch origin
git worktree add /tmp/f01-review origin/antigravity/F-01-typescript-strict-vitest
cd /tmp/f01-review
npm ci
npm run typecheck   # P0-2: exit 2, 40x TS6310
npm run test        # P0-3: 4 failed (boundaries.test.ts)
npm run check       # exit 2 на шаге typecheck
# P0-1:
echo "import { CrmService } from '@business-platform/module-crm'; export const s = new CrmService();" >> packages/modules/orders/src/index.ts
npm run lint        # exit 0 — нарушение пропущено
npm run build && npm run lint   # exit 1 — нарушение поймано
```

## Итог и следующая раздача

**REQUEST CHANGES.** Обязательные исправления: P0-1 (резолвинг границ без сборки), P0-2 (typecheck на чистом клоне), P0-3 (таймаут и независимость тестов границ от артефактов), плюс корректировка note в `agents/assignments.yaml` после повторной проверки. P2-6 требует явного решения владельца: Turborepo или зафиксированное отклонение.

После принятия F-01 безопасная раздача:

- **F-02** (docker compose: PostgreSQL, Redis, MinIO, mail stub; критерий «clone → зелёные тесты < 30 минут») и **F-03** (CI: lint, typecheck, unit, integration, build, аудит зависимостей) зависят только от F-01. Обе правят корень монорепо и конфигурацию проверок, поэтому по правилу групп несовместимости (AGENTS.md §8) отдать их **одному агенту последовательно**: сначала F-03 (красный пайплайн сразу зафиксирует P1-5 и защитит от регрессии P0-дефектов), затем F-02.
- **F-04** (миграции: tenants/users/sessions, RLS) не начинать до F-02: нужен поднимаемый PostgreSQL, а группа `db-schema` ведётся отдельным агентом.

## Повторная проверка после cf30b2c

**Дата:** 2026-08-15. **Проверяемый коммит:** `cf30b2c fix(monorepo): address F-01 review comments` (HEAD `origin/antigravity/F-01-typescript-strict-vitest`). Предыдущий раздел описывает коммит `f201eab` и не редактируется; всё, что ниже, — результаты прогона на `cf30b2c` в отдельном git worktree (общая рабочая копия не переключалась).

### Выполненные команды и результат

```bash
git fetch origin --prune
git worktree add --detach <tmp>/f01-recheck cf30b2c
npm ci --no-audit --no-fund   # exit 0, 429 пакетов, 27 с, предупреждений EBADENGINE нет
npm run typecheck             # exit 0 (tsc --build, без --noEmit — TS6310 больше нет)
npm run lint                  # exit 0 на чистой кодовой базе
npm run test                  # exit 0, 5/5 — но только если перед этим typecheck собрал dist/
npm run build                 # exit 0: turbo run build, 17/17 пакетов
npm run check                 # exit 0 с чистого состояния (см. оговорку ниже)
git diff --check origin/main  # exit 0
```

Отрицательные boundary-сценарии запускались трижды (core→module, module→module, ui→module): файл-нарушитель создавался, выполнялся `npm run lint`, файл удалялся.

### Что исправлено относительно f201eab

- **P0-2 закрыт.** `package.json:15` теперь `tsc --build` без `--noEmit`; на чистом клоне typecheck exit 0, ошибок TS6310 нет.
- **P2-6 закрыт.** Turborepo добавлен (`turbo.json`, зависимость `turbo ^2.4.4`); `npm run build` собирает все 17 workspace через turbo.
- **Преждевременный код удалён.** `packages/core/src/types/{money,id,errors,events,context,result}.ts`, тесты money/id, `crm-service.ts`, `contact.ts` удалены; `git grep` по `createMoney|generateUlid|UlidString|RequestContext|CrmService|OrderService` в packages/apps/tools — 0 совпадений. Скелеты пакетов ссылаются на будущие задачи (F-04, F-05, F-10, F-12, B-02).
- **Lock-файл воспроизводим**, `npm ci` проходит чисто; **EBADENGINE отсутствует** (engines уточнён, добавлен `packageManager`).
- **Гигиена diff**: в `origin/main...cf30b2c` нет dist/, coverage/, .turbo/, .env, секретов; `.gitignore` покрывает `dist/`, `.turbo/`, `coverage/`; `git diff --check` чист.
- Поле `pr` в доске заполнено (но см. новую проблему N-2 ниже).

### Что НЕ исправлено

- **P0-1 остаётся: границы по-прежнему не работают до сборки.** Все workspace-пакеты всё ещё указывают `main`/`exports` на `./dist/` (пример: `packages/modules/crm/package.json:6-13`), `eslint.config.js` не менялся. Сразу после `npm ci` без сборки `npm run lint` пропускает все три нарушения (exit 0 во всех трёх сценариях; `npx eslint <файл> --format json` — пустой массив messages). После `npm run build` то же нарушение ловится: `boundaries/dependencies ... moduleName="inventory" ... to ... moduleName="crm"`, exit 1. Требование повторной приёмки — «каждое нарушение обнаруживается штатным lint непосредственно после npm ci, без предварительного npm run build» — не выполнено.
- **P0-3 остаётся: `npm run test` без предварительной сборки красный.** На чистом клоне `npx vitest run` — 3 failed из 5 (все три sabotage-теста: `AssertionError: expected 0 to be greater than 0`, корень — P0-1). `npm run check` проходит только потому, что шаг typecheck (`tsc --build`) создаёт `dist/` до lint и test; порядок шагов маскирует дефект, а не устраняет его. Отдельный запуск `npm run lint` или `npm run test` сразу после клона — красный/слепой.

### Новая проблема

**N-2 (P1). Ссылка на PR в доске неверна.** `agents/assignments.yaml:38` указывает `pr: https://github.com/ochenstarik-ui/business-platform/pull/1`, однако PR #1 — это слитый PR консолидации документации (`codex/consolidation-v3-followup`, MERGED, `gh pr list --state all`). PR для ветки F-01 не создан. Запись в доске ссылается на чужой PR — нарушение AGENTS.md §9 (факт подменён).

### Вердикт повторной проверки

**REQUEST CHANGES.** Воспроизводимый дефект сохранён: отрицательные boundary-сценарии не обнаруживаются штатным lint сразу после `npm ci` без сборки (команды воспроизведения выше). Прогресс существенный (typecheck, Turborepo, удаление преждевременного кода, чистый diff), но критерий приёмки F-01 «нарушение границы модуля роняет сборку» для сценария чистого клона не выполнен, и запись в доске содержит неверную ссылку на PR.

Рекомендация исполнителю: устранить корень P0-1 (разрешение workspace-импортов в исходники без артефактов сборки — например, tsconfig `paths` + `eslint-import-resolver-typescript`, либо `exports`, указывающий на `src/index.ts`), после чего три sabotage-сценария и `npm run test` обязаны проходить сразу после `npm ci`; открыть реальный PR ветки F-01 и исправить ссылку в `agents/assignments.yaml`. Статус F-01 не менять до мержа.

## Финальная проверка после 29898fa

**Дата:** 2026-08-15. **Проверяемый коммит:** `29898fa fix(boundaries): resolve workspace imports in src and enforce clean clone boundary tests (F-01)` (HEAD `origin/antigravity/F-01-typescript-strict-vitest`). **PR:** `https://github.com/ochenstarik-ui/business-platform/pull/2`. Проверка в отдельном чистом worktree (detached HEAD 29898fa), общая рабочая копия не переключалась. Исторические выводы разделов выше не редактируются.

### Состояние PR #2

`gh pr view 2`: state **OPEN**, head `antigravity/F-01-typescript-strict-vitest`, base `main`, `mergeable: MERGEABLE`, `mergeStateStatus: UNSTABLE` (причина — упавший CI-чек, см. новый дефект ниже).

### Что исправлено относительно cf30b2c

- **P0-1 закрыт.** `tsconfig.base.json` получил `baseUrl` + `paths` на `src/index.ts` всех 17 workspace; `eslint.config.js:41` — `import/resolver.typescript.project: ['./tsconfig.base.json', './tsconfig.json']`. Все три отрицательных сценария теперь ловятся штатным lint **сразу после `npm ci`, без `dist/`** (вывод ниже).
- **P0-3 закрыт.** `tests/boundaries.test.ts` — явный таймаут 15000 мс на все четыре теста; `test:boundaries` и `test` проходят без предварительной сборки.
- **Маскировка порядком устранена.** `package.json:19` — новый порядок `check`: `lint → test:boundaries → typecheck → build → test`; границы проверяются до любой сборки.
- **N-2 закрыта.** `agents/assignments.yaml:38` ссылается на PR #2; PR существует и принадлежит ветке F-01.

### Выполненные команды (предписанный порядок) и результат

```bash
git fetch origin --prune
git worktree add --detach <tmp>/f01-final 29898fa
npm ci --no-audit --no-fund    # exit 0, 429 пакетов, EBADENGINE нет
npm run lint                   # exit 0 (чистая кодовая база, dist отсутствует)
npm run test:boundaries        # exit 0, 4/4 (dist отсутствует)
npm run test                   # exit 0, 5/5 (dist отсутствует)
npm run typecheck              # exit 0
npm run build                  # exit 0, turbo 17/17
npm run check                  # exit 0
git diff --check origin/main   # exit 0
```

Отрицательные сценарии выполнены до typecheck/build (файл-нарушитель создавался, `npm run lint`, файл удалялся; во всех трёх случаях exit 1, правило `boundaries/dependencies`):

```text
core -> module:
  packages/core/src/sabotage-core-to-module.ts
  1:33 error There is no policy allowing dependencies from elements of type "core"
       to elements of type "module" ... moduleName="crm"  boundaries/dependencies
module -> module:
  packages/modules/inventory/src/sabotage-module-to-module.ts
  1:33 error ... from elements of type "module" ... moduleName="inventory"
       to elements of type "module" ... moduleName="crm"  boundaries/dependencies
ui -> module:
  packages/ui/src/sabotage-ui-to-module.ts
  1:36 error ... from elements of type "ui" to elements of type "module"
       ... moduleName="orders"  boundaries/dependencies
```

### Новый дефект

**CI-1 (P1). CI на PR #2 красный: lock-файл не воспроизводится npm-версией CI.** Чек `Docs and API contract` упал: https://github.com/ochenstarik-ui/business-platform/actions/runs/31896222368 (шаг «Normative status banners are up to date», exit 1).

Механизм: `.github/workflows/validate.yml:21` выполняет `npm install --no-audit --no-fund` на Node 22. setup-node не включает corepack, поэтому `packageManager: npm@11.14.1` (`package.json:43`) игнорируется, и установка идёт npm 10.x из поставки Node 22. Закоммиченный `package-lock.json` создан npm 11 и содержит поля `libc` у платформенно-специфичных optional-зависимостей; npm 10 их снимает. В итоге lock-файл меняется, и последующий `git diff --quiet` падает.

Воспроизведение локально (совпадение с CI полное, включая 18+/72-):

```bash
npx -y npm@10 install --no-audit --no-fund
git diff --stat
#  package-lock.json | 90 +++++-------------------
#  1 file changed, 18 insertions(+), 72 deletions(-)
```

Ветка F-01 ввела и lock-файл, и `packageManager`, поэтому дефект относится к F-01, даже сам воркфлоу — территория будущего F-03. `mergeStateStatus: UNSTABLE` — прямое следствие этого чека.

Варианты исправления (любой один):
1. `npm ci --no-audit --no-fund` вместо `npm install` в `validate.yml` — `npm ci` не переписывает lock-файл; минимальная правка;
2. включить corepack в CI (`corepack enable` до установки), чтобы соблюдался `packageManager`;
3. перегенерировать lock-файл той мажорной версией npm, которая фактически работает в CI.

### Вердикт финальной проверки

**REQUEST CHANGES.** Все дефекты предыдущих раундов (P0-1, P0-2, P0-3, P2-6, N-2) исправлены и проверены; чистый прогон в предписанном порядке полностью зелёный, отрицательные boundary-сценарии обнаруживаются без сборки. Однако воспроизведён новый дефект CI-1: CI PR #2 красный из-за невоспроизводимости lock-файла под npm 10 в CI. До его устранения PR не готов к мержу.

F-01 остаётся `in_review`; статус `done` не ставился, мерж не выполнялся. Итоговый комментарий в PR #2 не оставлял — по условию приёмки комментарий оставляется при вердикте ACCEPT; findings зафиксированы здесь и в пуше ветки `opencode`.
