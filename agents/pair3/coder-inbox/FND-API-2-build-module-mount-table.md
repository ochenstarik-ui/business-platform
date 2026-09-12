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
