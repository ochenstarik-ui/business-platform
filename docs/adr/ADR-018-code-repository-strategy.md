# ADR-018: Код и спецификация в одном репозитории (монорепо)

## Status
Accepted

## Date
2026-09-04

## Context
С началом разработки (`docs/KRONA-000-DEVELOPMENT-KICKOFF.md`) требуется зафиксировать, где живёт код. Возник конфликт: `pilot1/PILOT-1-CODEBASE-LAYOUT.md` предписывал монорепозиторий кода **отдельно** от репозитория спецификации, тогда как материалы старта (KRONA-001) и аудит 2026-09-02 предполагали единый репозиторий кода и спецификации. Проект ведётся владельцем с несколькими ИИ-агентами; контракт (`api/openapi.yaml`) и генерируемые из него типы должны эволюционировать синхронно с кодом.

## Options Considered
### Option 1: Отдельный репозиторий кода (`business-platform-app`)
- **Pros:** чистое разделение «нормативная спека» / «реализация»; спека остаётся маленькой.
- **Cons:** контракт и его потребители в разных репо; рассинхрон OpenAPI ↔ типы ↔ реализация; два CI; сложнее для нескольких агентов; нет единого release SHA.

### Option 2: Монорепо — код и спецификация в `business-platform`
Код (`apps/`, `packages/`) рядом с `docs/`, `api/`, `agents/`, `scripts/`.
- **Pros:** один release SHA; OpenAPI и генерируемые типы обновляются одним PR; backend и frontend нельзя рассинхронизировать с контрактом; один CI (docs + code); проще traceability и работа агентов.
- **Cons:** репозиторий крупнее; нужно расширить CI кодовыми джобами, не ломая docs-проверки.

## Decision
Выбран **Option 2**. Код «Кроны» размещается в этом же репозитории `ochenstarik-ui/business-platform` как монорепо: `apps/{api,worker,admin}` + `packages/{core,db,contracts,ui,config,modules}` рядом с существующими `docs/`, `api/`, `agents/`, `scripts/`, `.github/`. Turborepo + npm workspaces (как и предполагал `PILOT-1-CODEBASE-LAYOUT`), меняется только «отдельный от спеки» → «в одном репо со спекой».

Существующий CI документации сохраняется; кодовые джобы (lint/typecheck/test/build/contract) добавляются рядом, а не вместо. `api/openapi.yaml` остаётся источником истины контракта; типы генерируются из него в `packages/contracts`.

Имя продукта остаётся **Business Platform** (`branding.product_name`); `krona-*` в именах сервисов/образов/доменов — внутреннее кодовое имя до отдельного brand-ADR.

## Consequences
### Positive
- Контракт, типы и реализация не расходятся; изменение OpenAPI и кода — одним PR.
- Один release SHA и единая traceability spec ↔ code.
- Проще многоагентная разработка и CI.

### Negative
- CI усложняется (docs + code); нужен кэш/Turborepo, чтобы docs-PR не гоняли кодовые джобы зря.
- Репозиторий растёт.

### Neutral
- `PILOT-1-CODEBASE-LAYOUT` обновляется ссылкой на это решение (внутренняя структура монорепо не меняется).

## Review Triggers
- Появление независимой команды/релизного цикла у отдельного компонента, требующего собственного репо.
- Ограничения CI/размера, делающие монорепо непрактичным.

## Связанные документы
`docs/KRONA-000-DEVELOPMENT-KICKOFF.md`, `pilot1/PILOT-1-CODEBASE-LAYOUT.md`, `03-ARCHITECTURE-OVERVIEW`, ADR-007.
