# KRONA-DEV-01 — Монорепо-каркас + App CI (минимальный скелет)

- **Кому:** antigravity
- **Дата:** 2026-09-04
- **От кого:** владелец проекта
- **Ветка:** `antigravity/krona-dev-01-scaffold`
- **Файл отчёта:** `../done/KRONA-DEV-01-monorepo-frontend-foundation.md`

## 0. Синхронизация (обязательно — агенты на разных машинах)

```bash
git fetch origin
git switch main && git pull --ff-only
git switch -c antigravity/krona-dev-01-scaffold
```
Перед push: `git fetch origin && git rebase origin/main`.

## Что нужно сделать

**Только каркас монорепо и CI.** Это разблокирующая задача — она должна сесть быстро и одним PR, чтобы дальше несколько исполнителей работали параллельно по непересекающимся пакетам. **Дизайн-токены, i18n, UI-kit, App Shell — НЕ здесь** (это Волна 1: KRONA-DEV-03/04/05, идут после мержа этой задачи).

1. **Монорепо (ADR-018, `PILOT-1-CODEBASE-LAYOUT`):** Turborepo + npm workspaces; Node ≥20; TypeScript strict; ESLint flat config + `eslint-plugin-boundaries`; Prettier; Vitest.
2. **Структура пакетов** (пустые, но валидные workspace-пакеты со своими `package.json`, `tsconfig`, index-заглушкой):
   `apps/{api,worker,admin}` + `packages/{core,db,contracts,ui,config,modules}`.
   Границы `eslint-plugin-boundaries` настроены так, что модули не импортируют друг друга в обход правил.
3. **`apps/admin` запускается** и рендерит плейсхолдер-страницу (React + TypeScript, стек фронта по `36-FRONTEND-ARCHITECTURE`; выбор Vite/Next зафиксировать в отчёте). Достаточно «Krona — заглушка», без токенов/тем/навигации.
4. **`apps/api`, `apps/worker`** — минимальные заглушки (стартуют, ничего не делают; наполнит KRONA-DEV-02).
5. **App CI** — отдельный workflow-джоб рядом с существующим docs-CI, **не ломая** джоб `Docs and API contract`: `lint`, `typecheck`, `test`, `build`. Turborepo remote/local cache, чтобы docs-only PR не гоняли кодовые джобы.

## Границы

- Ничего из Волны 1 (токены/i18n/ui-kit/shell) — не делать, иначе столкнёшься с DEV-03/04/05.
- Не трогать нормативные `docs/*`, ADR, `scripts/`, существующий docs-CI джоб.
- Не переименовывать продукт: `krona-*` — кодовое имя пакетов/приложений, product_name остаётся `Business Platform`.
- Замеченное рядом — списком в отчёт, без самовольных правок.

## Как проверить результат

- `npm ci && npm run build` — зелёный; app-CI джоб зелёный; docs-CI (`node scripts/check-docs.mjs`, `node scripts/tasks.mjs validate`) не сломан.
- `apps/admin` запускается локально и открывает плейсхолдер.
- Каждый пакет `packages/*` и `apps/*` — валидный workspace (резолвится, типизируется, линтуется).
- ESLint boundaries реально запрещает кросс-импорт (приведи пример проверки в отчёте).

## Контекст и ограничения

- Спеки: `docs/KRONA-000-DEVELOPMENT-KICKOFF.md`, `docs/krona/README.md`, `docs/pilot1/PILOT-1-CODEBASE-LAYOUT.md`, `docs/36-FRONTEND-ARCHITECTURE.md`, ADR-006/007/018.
- Ветка `antigravity/...`, PR в `main`. **Не мержить самому** — приёмка ревьюером (claude). Запись в `agents/assignments.yaml` до начала работы.
- Ветвление develop/staging (KRONA-001) — позже; пока feature → `main`.
- Не определено → «не определено» в отчёт, без выдумки.
