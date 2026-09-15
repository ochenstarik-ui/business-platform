# Отчёт: FND-API-37 — перечень встроенных маршрутов должен быть один

- **Задание:** `../inbox/FND-API-37-builtin-routes-single-source.md` (перенесён в done)
- **Агент:** grok
- **Дата:** 2026-09-15
- **Ветка / коммиты:** `grok/builtin-routes-single-source` / ff9a3c47ecb10a720646e2bba6a4cb303ed433b1
- **PR:** не открывался (по протоколу)

## Что сделано

1. **`apps/api/src/server.ts`** — перечень корней вынесен в именованный экспорт
   `BUILTIN_ROUTE_ROOTS` (девять корней: `/health`, `/ready`, `/dashboard`,
   `/context`, `/sessions`, `/contacts`, `/companies`, `/orders`, `/history`).
   `isBuiltinRoute` выводится из него: истина, если путь равен корню или
   начинается с `корень/`. Смысл прежний; `/healthz` по-прежнему не встроенный.
2. **`apps/api/tests/serve-admin.test.ts`** — сверка Caddy `@api` ↔ builtin
   берёт корни из `BUILTIN_ROUTE_ROOTS`, а не из ручного `CANDIDATE_ROOTS`.
   Разбор Caddyfile без изменений. Добавлен явный кейс на `/healthz`.
3. `Caddyfile` не менялся. `assignments.yaml` не трогался (FND-* не на доске).

## Доказательство, что проверка умеет падать

Команда:

```text
npx vitest run apps/api/tests/serve-admin.test.ts -t "every exported builtin root"
```

1. Временно добавлен выдуманный корень `/__fnd37_fake_route__` в `BUILTIN_ROUTE_ROOTS`.
   Отказ дословно:

   `Caddy @api is missing exact path '/__fnd37_fake_route__' which isBuiltinRoute accepts`

2. Временно убраны `/history` и `/history/*` из строки `@api path` в `Caddyfile`.
   Отказ дословно:

   `Caddy @api is missing exact path '/history' which isBuiltinRoute accepts`

3. Оба изменения возвращены. Повторный прогон FND-API-36 — три теста зелёные.

## Как проверено

Гейт (корень монорепо):

```text
npm run lint       — green (eslint .)
npm run typecheck  — green (tsc --build)
npm test           — green (5648 passed | 4 skipped)
npm run build      — green (turbo, 15/15)
```

## Что не сделано

- PR не открывался.
- `assignments.yaml` не трогался.
- Маршруты не добавлялись и не удалялись — только единый перечень.

## Замечено рядом

Нет.

## Вопросы к приёмке

Нет.
