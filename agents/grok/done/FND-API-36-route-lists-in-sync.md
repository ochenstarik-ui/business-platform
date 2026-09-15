# Отчёт: FND-API-36 — два списка маршрутов, которые обязаны совпадать

- **Задание:** `../inbox/FND-API-36-route-lists-in-sync.md` (перенесён в done)
- **Агент:** grok
- **Дата:** 2026-09-15
- **Ветка / коммиты:** `grok/route-lists-in-sync` / c3520f53a5d0f4480466835d06e66b5f60822df6
- **PR:** не открывался (по протоколу)

## Что сделано

1. **`apps/api/tests/serve-admin.test.ts`** — добавлен блок
   `describe('FND-API-36: Caddy @api and isBuiltinRoute stay in sync')`:
   - импорт `isBuiltinRoute` из `../src/server.js` (как в остальных тестах API);
   - переиспользованы `parseCaddyApiPaths` и чтение `Caddyfile`;
   - корни builtin собираются **пробой** кандидатов (известный список + негативы +
     корни из Caddy минус `/api/v1`): `isBuiltinRoute(root)` или `isBuiltinRoute(root+'/x')`;
   - для каждого такого корня: Caddy обязан содержать и `root`, и `root/*`
     (как у `requiredPrefixes`);
   - для каждого паттерна Caddy `@api`, кроме `/api/v1` и `/api/v1/*`:
     `isBuiltinRoute` обязан знать этот корень;
   - сообщения об ошибке называют **конкретный** путь и сторону, где его нет.
2. `apps/api/src/**`, `Caddyfile`, Dockerfile, docker-compose, deployments **не трогались**.
3. `assignments.yaml` не трогался (FND-* не на доске).

## Находка: списки сейчас совпадают

На текущем `main` (`401c028`) перечень Caddy `@api` и `isBuiltinRoute` согласованы:
корни `/health`, `/ready`, `/dashboard`, `/context`, `/sessions`, `/contacts`,
`/companies`, `/orders`, `/history` — с обеих сторон; `/api/v1` только в Caddy
(модули), как и задумано. Расхождения нет — править исходники не пришлось.

## Доказательство, что проверка умеет падать

Временно в `collectBuiltinRoots` добавлен фейковый корень `/__fnd36_fake_route__`,
прогон:

```text
npx vitest run apps/api/tests/serve-admin.test.ts -t "FND-API-36"
```

Упал с сообщением:

`Caddy @api is missing exact path '/__fnd36_fake_route__' which isBuiltinRoute accepts`

Инъекцию убрал. Повторный прогон — оба теста FND-API-36 зелёные.

## Как проверено

Гейт (корень монорепо):

```text
npm run lint       — green (eslint .)
npm run typecheck  — green (tsc --build)
npm test           — green (5621 passed | 4 skipped)
npm run build      — green (turbo, 15/15)
```

Docker/Caddy для этой проверки не нужны: читается файл и вызывается функция.

## Что не сделано

- PR не открывался.
- `assignments.yaml` не трогался.
- `src/**` / Caddyfile не менялись (согласованы).

## Замечено рядом

Нет.

## Вопросы к приёмке

Нет.
