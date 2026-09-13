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

## Отчёт кодера (2026-09-13)
- **Ветка:** `pair3/module-http`
- **Что сделано:**
  1. Опубликована поверхность в первом коммите (сигнал тестеру):
     - Экспортированы типы `ModuleHttpOutcome`, `ModuleDecision` и сигнатура функции `toModuleHttpResponse(decision: unknown): Result<ModuleHttpOutcome, ValidationError>` в `apps/api/src/module-http.ts`.
     - Запушена ветка `pair3/module-http` в `origin` (коммит `33728f1`).
  2. Полностью реализована функция `toModuleHttpResponse` (коммит `1937a65`):
     - Требование 1: валидация `decision` на не-объект / `null` / массив / отсутствие собственного строкового свойства `kind` -> `err(new ValidationError({ field: 'decision', reason: 'invalid_type' }))`. Неизвестный `kind` -> fail-closed возврат `err(new ValidationError({ field: 'kind', reason: 'invalid_value' }))`.
     - Требование 2: при `kind: 'dispatch'` выполняется безопасное извлечение `moduleId` и `rest`. Если они отсутствуют как собственные свойства или не являются строками -> `err(new ValidationError({ reason: 'invalid_type' }))`. При успехе возвращается `ok(Object.freeze({ kind: 'proceed', moduleId, rest }))`.
     - Требование 3 & 4 (главное требование безопасности): при `kind: 'not_found'` и `kind: 'forbidden'` возвращается абсолютно идентичный HTTP-ответ 404 `{ status: 'not_found' }`. Результаты для `forbidden` и `not_found` глубоко равны (`toEqual`), маскируя факт существования модулей от сканирования.
     - Требование 5: при `kind: 'unavailable'` возвращается `ok(Object.freeze({ kind: 'respond', statusCode: 503, body: Object.freeze({ status: 'module_unavailable' }) }))`.
     - Требование 6: в теле ответа (`body`) гарантированно отсутствует `moduleId` для всех исходов `respond`.
     - Требование 7: все результирующие объекты и вложенные объекты `body` заморожены через `Object.freeze`. Входной объект не мутируется. Проверки prototype-safe через `Object.prototype.hasOwnProperty.call`.
     - Требование 8: чистая функция без `throw`, возвращает только `Result`. Детали ошибок содержат только `{ field, reason }` без отражения исходного ввода. Все заглушки `throw 'не реализовано'` полностью убраны.
  3. Дисциплина ролей (PAIRED-TESTING): кодер работал строго в `src/**` (`apps/api/src/module-http.ts`). Файлы тестов (`tests/**`) не создавались, не изменялись и не просматривались. Файлы `server.ts`, `module-request.ts`, `module-route.ts`, `authorization.ts` не модифицировались.
  4. Оркестрация двумя моделями: черновик реализации выполнен Flash (high), аудит краевых случаев, инвариантов и чистоты контракта — Gemini Pro (high).
  5. Локальный гейт:
     - `npm run lint` — ОК (0 ошибок).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок).
     - `npm test` (`vitest run`) — ОК (114 test files passed, 1 skipped, 2886 passed, 0 failed).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов собраны успешно).
- **Что спорно:**
  - Спорных моментов нет. Все требования спецификации FND-API-5 соблюдены в точности.

## Отчёт тестировщика (2026-09-13)
- **Ветка:** `pair3/module-http`
- **Что сделано:**
  1. Создан исчерпывающий тестовый комплект в `apps/api/tests/module-http.test.ts` (27 тестов) строго по тексту спецификации FND-API-5, без просмотра и модификации реализации в `src/**`.
  2. Проверены все требования спецификации:
     - Требование 1: валидация входа (fail-closed). Не-объекты (null, undefined, числа, строки, булевы, символы, bigint, функции), массивы, объекты без строкового `kind` возвращают `err(ValidationError { field: 'decision', reason: 'invalid_type' })`. Неизвестные значения `kind` возвращают `err(ValidationError { field: 'kind', reason: 'invalid_value' })`.
     - Требование 2: `kind: 'dispatch'` транслируется в `ok({ kind: 'proceed', moduleId, rest })`. Отсутствие или нестроковый тип `moduleId` / `rest` возвращает `err(ValidationError { reason: 'invalid_type' })`. Посторонние поля во входном объекте отсекаются.
     - Требование 3: `kind: 'not_found'` возвращает `ok({ kind: 'respond', statusCode: 404, body: { status: 'not_found' } })`.
     - Требование 4 (главное требование безопасности): `kind: 'forbidden'` возвращает ровно тот же ответ, что и `not_found`: код `404`, тело `{ status: 'not_found' }` (не 403!). Тест глубокого равенства `toEqual` между результатами `forbidden` и `not_found` подтверждает их полную неотличимость, исключая возможность перебора установленных модулей и существующих прав.
     - Требование 5: `kind: 'unavailable'` возвращает `ok({ kind: 'respond', statusCode: 503, body: { status: 'module_unavailable' } })`.
     - Требование 6: подтверждено полное отсутствие утечки `moduleId` в сериализованном теле ответа `body` для всех исходов `respond` (`unavailable`, `forbidden`, `not_found`).
     - Требование 7: проверена неизменяемость (результаты `proceed` и `respond`, а также вложенный объект `body` заморожены через `Object.freeze`); входные объекты не мутируются; функции безопасны к объектам с прототипом `null`, экранированным `hasOwnProperty` и свойствам из прототипа.
     - Требование 8: функции не бросают исключений (включая объекты с бросающими геттерами), ошибки не содержат отражённого пользовательского ввода. Мутационная чувствительность подтверждена.
- **Результаты гейта:**
  - `npm run lint` — **ОК** (0 ошибок).
  - `npm run typecheck` (`tsc --build`) — **ОК** (0 ошибок).
  - `npm test` (`vitest run`) — **ОК** (115 test files passed, 1 skipped, 2913 passed, **0 failed**):
    - `apps/api/tests/module-http.test.ts` — 27 passed, 0 failed.
    - `tests/boundaries.test.ts` — 4 passed, 0 failed.
  - `npm run build` (`turbo run build`) — **ОК** (15 из 15 пакетов собраны успешно).
- **Дисциплина ролей:**
  - Тестировщик создал исключительно тестовый файл `apps/api/tests/module-http.test.ts` в `tests/**`.
  - Файлы реализации `src/**` не просматривались и не изменялись.
- **Статус:** Всё зелёное (0 фейлов, заглушек нет, реальный прогон гейта подтверждён). Задача перенесена в `agents/pair3/done/`.
