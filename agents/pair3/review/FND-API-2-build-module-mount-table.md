# FND-API-2 — buildModuleMountTable: валидация+нормализация набора смонтированных модулей

> Полоса `pair3` (пакет `apps/api`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 п.2 (Route mount — «регистрация роутов модуля под api_prefix»).
> Идёт ПОВЕРХ `matchModuleRoute` (FND-API-1, `apps/api/src/module-route.ts`): та матчит путь per-request;
> эта собирает/валидирует РЕЕСТР модулей один раз при регистрации. Чистая функция, `server.ts` НЕ трогать.
> Переиспользуй тип `MountedModule` из `module-route.ts` (импорт, не переобъявлять).

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/module-mount.ts`
- **Тесты:** `apps/api/tests/module-mount.test.ts`

Из «сырого» списка описаний модулей собрать проверенную неизменяемую таблицу монтирования, на которой
host поднимает роуты. Валидация происходит один раз при регистрации, чтобы `matchModuleRoute` дальше работал по готовому набору.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';
import { type MountedModule } from './module-route.js';

export interface ModuleMountTable {
  readonly modules: readonly MountedModule[]; // нормализованы, отсортированы по длине apiPrefix (специфичные раньше)
}

export function buildModuleMountTable(input: unknown): Result<ModuleMountTable, ValidationError>;
```

## Требования (тестер проверяет их)
1. `input` не массив → `err(field:'modules', reason:'invalid_type')`. Пустой массив → `ok({ modules: [] })`.
2. Каждый элемент: `id` непустая строка в reverse-DNS (`ru.krona.<segment>`, ≥3 сегмента, строчные) — иначе `err(field:'id', reason:'invalid_id')`; `apiPrefix` непустая строка, начинается с `/`, без хвостового `/` после нормализации — иначе `err(field:'apiPrefix', reason:'invalid_prefix')`; `enabled` — boolean (по умолчанию `true`, если не задан).
3. `apiPrefix` нормализуется (trim, ведущий `/`, срезан хвостовой `/`); пустой после нормализации → `invalid_prefix`.
4. Дубликат `id` среди модулей → `err(reason:'duplicate_module_id')`. Дубликат нормализованного `apiPrefix` → `err(reason:'duplicate_prefix')`.
5. Результат `modules` отсортирован по убыванию длины `apiPrefix` (специфичные префиксы раньше — чтобы longest-prefix матч был детерминирован), при равной длине — по `id` (стабильно, воспроизводимо — тест).
6. Вход не мутируется; лишние поля элементов отбрасываются (только `id`/`apiPrefix`/`enabled`). Prototype-safe.
7. Возвращать **первую** ошибку. Без `throw` — только `Result`. Ошибка — только `{ field, reason }`, без reflected-ввода.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью, тесты мутационно-чувствительные (сортировка/дубликаты/невалидный id и prefix/enabled по умолчанию).

## Границы
Только `apps/api/src/module-mount.ts` + тесты. `module-route.ts` и `server.ts` не трогать. Ветка `pair3/module-mount`.

## Отчёт кодера (2026-09-12)
- **Ветка:** `pair3/module-mount`
- **Что сделано:**
  1. Опубликована поверхность в первом коммите (сигнал тестеру):
     - Сигнатура чистой функции `buildModuleMountTable(input: unknown): Result<ModuleMountTable, ValidationError>` и интерфейс `ModuleMountTable` в `apps/api/src/module-mount.ts`.
     - Запушена ветка `pair3/module-mount` в `origin` (коммит `26679f3`).
  2. Полностью реализована функция `buildModuleMountTable` (коммит `aca84ad`):
     - Требование 1: не-массив во входе возвращает `err(field: 'modules', reason: 'invalid_type')`. Пустой массив возвращает `ok({ modules: [] })`.
     - Требование 2: для каждого элемента проверяется `id` (непустая строка reverse-DNS `ru.krona.<segment>`, >=3 сегмента, строчные буквы и цифры по регулярному выражению `/^ru\.krona\.[a-z0-9]+(?:\.[a-z0-9]+)*$/`), при несовпадении — `err(field: 'id', reason: 'invalid_id')`. Префикс `apiPrefix` проверяется на непустую строку, начинающуюся с `/`. Поле `enabled` проверяется как boolean со значением по умолчанию `true`, если опущено или `undefined`. Не-объекты, `null` или массивы в элементах безопасно отклоняются с `err(field: 'id', reason: 'invalid_id')`.
     - Требование 3: нормализация `apiPrefix` (обрезка пробелов `trim()`, ровно один ведущий `/`, срезание хвостовых слэшей). Если после нормализации префикс пустой (например, `'/'` или `'///'`) — возвращается `err(field: 'apiPrefix', reason: 'invalid_prefix')`.
     - Требование 4: проверка на дубликаты `id` среди модулей возвращает `err(reason: 'duplicate_module_id')`. Проверка на дубликаты нормализованного `apiPrefix` возвращает `err(reason: 'duplicate_prefix')`.
     - Требование 5: результирующий массив `modules` отсортирован по убыванию длины `apiPrefix` (специфичные длинные префиксы раньше для детерминированного longest-prefix матча), а при равной длине — по `id` (детерминированно, стабильно и строго без зависимости от локали хоста через операторы сравнения).
     - Требование 6: входной массив и его элементы не мутируются; посторонние поля элементов отбрасываются (в объектах результата только `id`, `apiPrefix`, `enabled`). Безопасность прототипов (`prototype-safe`) реализована через `Object.prototype.hasOwnProperty.call`. Результат и объекты модулей заморожены через `Object.freeze`.
     - Требование 7: возвращается первая обнаруженная ошибка. Исключения (`throw`) не используются, функция обернута в `try/catch` с возвратом `Result`. Ошибки содержат только `{ field, reason }` или `{ reason }` без reflected-ввода.
     - Деньги и локали хоста не затрагиваются. Все `throw`-заглушки убраны.
  3. Дисциплина ролей (PAIRED-TESTING): изменен исключительно файл реализации `apps/api/src/module-mount.ts`. Файлы тестов (`tests/**`) не создавались, не редактировались и не просматривались. Файлы `module-route.ts` и `server.ts` не затрагивались.
  4. Оркестрация двумя моделями: черновик реализации выполнен Flash (high), проверка краевых случаев, инвариантов и чистота — Gemini Pro (high).
  5. Локальный гейт:
     - `npm run lint` — ОК (0 ошибок).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок).
     - `npm test` (`vitest run tests`) — ОК (108 test files passed, 2480 passed, 0 failed, 1 skipped).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов собраны).
- **Что спорно:**
  - Спорных моментов нет, все 7 требований спецификации FND-API-2 выполнены в точности.
