# Отчёт: KRONA-DEV-07 — Shared kernel в packages/core

- **Задание:** `../inbox/KRONA-DEV-07-core-kernel.md`
- **Агент:** grok
- **Дата:** 2026-09-05
- **Ветка / коммиты:** `grok/krona-dev-07-core-kernel` (`ba9d1a5`, `8d8c93e`, `ccb6a9d`)
- **PR:** https://git.ochenstarik.ru/ochenstarik/business-platform/pulls/6

## Что сделано

Доменно-нейтральное ядро в `packages/core` (чистый TypeScript, без UI/DB/HTTP, без новых runtime-зависимостей):

1. **Result** — `packages/core/src/result.ts`: `Result<T,E>` ok/err + `ok`/`err`/`isOk`/`isErr`/`map`/`mapErr`/`flatMap`/`unwrap`/`unwrapOr`.
2. **DomainError** — `packages/core/src/errors.ts`: `ValidationError` (`VALIDATION_ERROR`), `NotFoundError` (`NOT_FOUND`), `ConflictError` (`CONFLICT`), `ForbiddenError` (`FORBIDDEN`). `message === code` (машинные коды, без локализованного текста).
3. **Ulid** — `packages/core/src/ulid.ts`: branded `Ulid`, Crockford Base32, 26 символов, monotonic в пределах миллисекунды; `generateUlid` / `isUlid` / `parseUlid` / `assertUlid`.
4. **Money** — `packages/core/src/money.ts`: `bigint` minor units + ISO-4217; `addMoney`/`subMoney`/`compareMoney` с отказом при mismatch; транспорт `amount_minor: string` (`toTransport`/`fromTransport`).
5. **DateTime** — `packages/core/src/datetime.ts`: UTC-инстанты + `zonedParts` через `Intl` (без ручной сборки display-строк).
6. **Actor types** — `packages/core/src/actor.ts`: `Permission`, `Role`, `ActorContext` (только типы; без authz-проверок).
7. Реэкспорт из `packages/core/src/index.ts`; сохранены `KRONA_CORE_VERSION` / `KRONA_PLATFORM_NAME`.
8. Vitest: `packages/core/tests/core.test.ts` (Result, ошибки, ULID, Money edge cases, DateTime, Actor).

## Как проверено

```text
npx vitest run
  Test Files  2 passed (2)
  Tests  16 passed (16)   # 12 core + 4 boundaries

npx tsc --build                 # exit 0
npx turbo run build --filter=@krona/core   # exit 0
npx eslint packages/core        # exit 0
```

Grep по `packages/core/src`:

- нет `amount`/`amount_minor` как `number` — none
- нет кириллицы — none
- нет `parseFloat` / `toFixed` — none

## Что не сделано

- Не финализирован открытый PA-07 (формат транспорта денег) — сделан безопасный вариант `amount_minor: string`.
- Не добавлен агент `grok` в `agents/roster.yaml` и задача `KRONA-DEV-07` в план `F-*` (вне разрешённых путей). Из-за этого `node scripts/tasks.mjs validate` сообщает:
  - `KRONA-DEV-07: задачи нет в плане разработки`
  - `KRONA-DEV-07: неизвестный агент «grok»`
  Требуется отдельная правка оркестратора/владельца, иначе docs-CI step «Validate agent task board» будет красным.

## Замечено рядом

- В `agents/roster.yaml` нет записи `grok` / `branch_prefix: grok/`, хотя Wave-1 inbox уже выдаёт задачу grok.
- `KRONA-DEV-*` wave-задачи не отображены в `PILOT-1-DEVELOPMENT-PLAN.md` (только `F-*`…), при этом `assignments.yaml` для DEV-01 использует `F-01`.
- `@krona/core` зависит от `@krona/config` в `package.json` scaffold, но ядро config не импортирует — зависимость пока номинальная.

## Вопросы к приёмке

1. Имена полей ActorContext: camelCase (`tenantId`) vs snake_case из формулировки задания (`tenant_id`) — выбран camelCase для TS; нужен ли dual export?
2. Currency mismatch → `ValidationError` / `VALIDATION_ERROR` (ядро) vs доменный `CURRENCY_MISMATCH` из каталога финансов — ок ли для kernel?
