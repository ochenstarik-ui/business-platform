# FND-API-5 — toModuleHttpResponse: решение host'а → HTTP-ответ без утечки существования модулей

> Полоса `pair3` (пакет `apps/api`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 п.2. Идёт ПОВЕРХ `resolveModuleRequest` (FND-API-4).
> Чистая функция. `server.ts`, `module-request.ts`, `module-route.ts`, `authorization.ts` — НЕ трогать, только импортировать типы.

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/module-http.ts`
- **Тесты:** `apps/api/tests/module-http.test.ts`

Превратить `ModuleDecision` (из `./module-request.js`) в готовый HTTP-ответ в том виде, в котором
сервер уже их отдаёт: `sendJson(response, statusCode, body)`, где `body` — `{ status: '<snake_case>' }`
(см. существующие вызовы в `server.ts`, например `sendJson(response, 404, { status: 'not_found' })`).

## ГЛАВНОЕ ТРЕБОВАНИЕ БЕЗОПАСНОСТИ
`forbidden` отдаётся как **404 `{ status: 'not_found' }`**, а НЕ как 403.
Причина: в `apps/api/src/authorization.ts` уже принято это решение — `requirePermission` бросает
`NotFoundError`, «чтобы вызывающий не мог выяснить, существует ли объект». Если отвечать 403, то по
разнице кодов можно перебором выяснить, какие модули установлены у тенанта и какие права существуют.
Ответы на `forbidden` и `not_found` должны быть **неотличимы** — одинаковый код и одинаковое тело.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';
import { type ModuleDecision } from './module-request.js';

export type ModuleHttpOutcome =
  | { readonly kind: 'proceed'; readonly moduleId: string; readonly rest: string }
  | {
      readonly kind: 'respond';
      readonly statusCode: number;
      readonly body: { readonly status: string };
    };

export function toModuleHttpResponse(decision: unknown): Result<ModuleHttpOutcome, ValidationError>;
```

## Требования (тестер проверяет их)
1. `decision` не объект / null / массив / без строкового `kind` → `err(field:'decision', reason:'invalid_type')`.
   Неизвестный `kind` → `err(field:'kind', reason:'invalid_value')` (НЕ «пропустить дальше» — fail closed).
2. `kind:'dispatch'` → `ok({ kind:'proceed', moduleId, rest })`. Если у `dispatch` нет строковых `moduleId`/`rest` → `err(reason:'invalid_type')`.
3. `kind:'not_found'` → `ok({ kind:'respond', statusCode: 404, body: { status: 'not_found' } })`.
4. `kind:'forbidden'` → **ровно тот же ответ, что и `not_found`**: `404`, `{ status: 'not_found' }`.
   Отдельный тест: результаты для `forbidden` и `not_found` глубоко равны между собой.
5. `kind:'unavailable'` → `ok({ kind:'respond', statusCode: 503, body: { status: 'module_unavailable' } })`.
6. **В теле ответа не должно быть `moduleId`** ни в одном из случаев `respond` — ни для `unavailable`,
   ни для остальных. Отдельный тест: в сериализованном `body` нет подстроки с идентификатором модуля.
7. Результат заморожен (`Object.freeze`, включая `body`), вход не мутируется. Prototype-safe.
8. Без `throw` — только `Result`. Ошибка — только `{ field, reason }`, без reflected-ввода.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.
Тесты мутационно-чувствительные: все четыре `kind`, неизвестный `kind`, неотличимость forbidden/not_found, отсутствие `moduleId` в теле.

## Границы
Только `apps/api/src/module-http.ts` + тесты. Ветка `pair3/module-http`.
