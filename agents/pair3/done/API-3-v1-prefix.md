# API-3 — базовый путь /api/v1 (P1-1)

> Полоса `pair3`. Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

Операционная задача (не из плана — на доску не добавляй). Находка всех аудитов:
OpenAPI объявляет base URL `https://{host}/api/v1`, но сервер обслуживает
корневые пути (`/contacts`, `/orders`…), Caddy префикс не снимает. Клиент по
спеке зовёт `/api/v1/contacts` → 404. Привести в соответствие **в сервере**
(вариант B — без правки Caddyfile), чтобы фикс был чистым и тестируемым.

- **Пакет:** `apps/api`
- **Правит кодер:** `apps/api/src/server.ts`
- **Тесты:** `apps/api/tests/server.test.ts` (или новый `tests/api-prefix.test.ts`)

## Сигнатура (кодер публикует первым коммитом)
```ts
// В apps/api/src/server.ts — чистая экспортируемая функция:
export function normalizeApiPath(pathname: string): string;
```
Снимает ровно ОДИН ведущий сегмент `/api/v1` из `pathname`; вызывается один раз
над `url.pathname` до сопоставления маршрутов, результат идёт в существующую
логику матчинга (корневые пути не меняются).

## Требования (тестер проверяет их)
1. `/api/v1/contacts` → обрабатывается как `/contacts`; `/api/v1/orders/{id}/confirm`
   → как `/orders/{id}/confirm`. Все существующие корневые маршруты продолжают
   работать **без** префикса (обратная совместимость).
2. Префикс снимается **один раз**: `/api/v1/api/v1/x` → `/api/v1/x` (не рекурсивно).
3. Пустой остаток нормализуется в `/` (`/api/v1` → `/`, `/api/v1/` → `/`).
4. Не задевать пути, где `api`/`v1` — часть имени (`/apiv1x`, `/api/v2/...`
   не трогать). Снимать строго сегмент `/api/v1`.
5. Health/ready (`/healthz`, `/readyz` или как в коде) и все текущие тесты
   `server.test.ts` остаются зелёными.

## Проверка
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.
Тестер: и `/contacts`, и `/api/v1/contacts` доходят до обработчика; двойной
префикс снимается один раз; `/apiv1x` не тронут; health/ready целы.

## Границы
Только `apps/api/src/server.ts` (кодер) + тесты (тестер). Caddyfile НЕ трогать
(выбран серверный вариант). Другие модули `apps/api/src/*` не менять.
Сдавать по `agents/pair/PAIR-LOOP.md`: ветка `pair3/api-v1-prefix`.

## Отчёт о выполнении (кодер agy3-codex)

- **Ветка:** `pair3/api-v1-prefix`
- **Файлы:**
  - `apps/api/src/server.ts` (экспорт и реализация `normalizeApiPath`, нормализация путей в `createApiServer`)
- **Выполнено:**
  - Сигнатура чистой экспортируемой функции `normalizeApiPath(pathname: string): string` опубликована первым коммитом (`9b823e1`).
  - Реализована функция `normalizeApiPath`:
    - Снимает ровно один ведущий сегмент `/api/v1` из пути.
    - Одиночный `/api/v1` и `/api/v1/` нормализуются в корневой путь `/`.
    - Не задевает пути, где `api` или `v1` являются частью имени сегмента (например, `/apiv1x`, `/api/v2/...`).
    - Двойной префикс `/api/v1/api/v1/x` обрабатывается нерекурсивно, превращаясь в `/api/v1/x`.
  - В `createApiServer` все сопоставления маршрутов (`/health`, `/ready`, `/sessions*`, `/context`, `/dashboard`, `/orders*`, `/contacts*`, `/companies*`, `/history*`) переведены на использование нормализованного `pathname` из `normalizeApiPath(url.pathname)`.
  - Корневые маршруты (без префикса `/api/v1`) продолжают работать без изменений (полная обратная совместимость).
  - Оркестрация двумя моделями:
    - Черновик реализации: Flash (high).
    - Доработка и проверка краевых случаев (нормализация пустого остатка, нерекурсивное снятие префикса, сохранение query parameters через `url.searchParams`): Gemini Pro (high).
  - Полный гейт проверок пройден успешно:
    - `npm run lint` — 0 ошибок.
    - `npm run typecheck` — успешно.
    - `npm test` — 61 test files passed, 868 passed, 1 skipped, 0 failed.
    - `npm run build` — все 15 пакетов собраны успешно.
  - Дисциплина ролей строго соблюдена: правки внесены исключительно в `apps/api/src/server.ts`, файлы тестов (`tests/**`) не просматривались и не изменялись.
- **Спорные моменты:**
  - Отсутствуют. Поведение строго соответствует требованиям API-3 и спецификации OpenAPI.

## Отчёт о приёмке (тестировщик agy3-test)

- **Ветка:** `pair3/api-v1-prefix`
- **Тесты:** `apps/api/tests/api-prefix.test.ts` (10 тестов, все требования спецификации API-3 покрыты).
- **Результаты прогона гейта:**
  - `npm run lint` — ОК (0 ошибок).
  - `npm run typecheck` — ОК (компиляция TypeScript без ошибок).
  - `npm test` — ОК (61 test files passed, 868 passed, 1 skipped, 0 failed).
    - `apps/api/tests/api-prefix.test.ts` — 10/10 passed.
    - `apps/api/tests/server.test.ts` — 13/13 passed.
  - `npm run build` — ОК (все 15 пакетов monorepo успешно собраны).
- **Дисциплина ролей:**
  - Тестировщик владеет исключительно `tests/**` (`apps/api/tests/api-prefix.test.ts`).
  - Файлы реализации `src/**` не просматривались и не изменялись.
- **Статус:** Всё зелёное. Перенесено в `agents/pair3/done/`.

