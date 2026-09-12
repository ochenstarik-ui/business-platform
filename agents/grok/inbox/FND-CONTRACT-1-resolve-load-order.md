# FND-CONTRACT-1 (grok) — resolveModuleLoadOrder: порядок загрузки модулей

> Исполнитель — **grok** (solo: реализация + тесты в одном заходе, ветка `grok/*`).
> Пакет `packages/contracts`. Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 (Module Loader).
> Работает поверх `BlockManifest` из `packages/contracts/src/BlockContract.ts` (НЕ менять) и рядом с
> `validateBlockManifest` (CONTRACT-1). Пара-6 не поднята — задачу ведёт grok.

- **Пакет:** `packages/contracts`
- **Новый файл:** `packages/contracts/src/load-order.ts`
- **Тесты:** `packages/contracts/tests/load-order.test.ts`
- **Экспорт:** дополнить `packages/contracts/src/index.ts`.

Определить корректный порядок загрузки модулей по их зависимостям.

## Сигнатура
```ts
import { type Result, ValidationError } from '@krona/core';
import { type BlockManifest } from './BlockContract.js';

export function resolveModuleLoadOrder(
  manifests: readonly BlockManifest[],
): Result<string[], ValidationError>;
```

## Требования (покрыть тестами)
1. Топологическая сортировка по `dependencies` (hard): зависимость грузится раньше зависящего.
   `[staff(dep core), core]` → `ok(['ru.krona.core','ru.krona.staff'])`.
2. `optional_dependencies` учитываются в порядке **только если** соответствующий модуль присутствует; отсутствующий optional — игнор (не ошибка).
3. Отсутствует hard-зависимость (нет в наборе) → `err(ValidationError { field:'dependencies', reason:'missing_dependency' })`.
4. Циклическая зависимость → `err(field:'dependencies', reason:'dependency_cycle')`.
5. Дубликат `id` среди манифестов → `err(reason:'duplicate_module_id')`.
6. Детерминированный порядок при равноправных узлах (стабильно, напр. по исходному порядку/алфавиту id) — тест на воспроизводимость.
7. Пустой набор → `ok([])`. Без `throw` — только `Result`. Ошибка — только `{ field, reason }`, без reflected-ввода.

## Гейт
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью (не заглушку), тесты мутационно-чувствительные (цикл/missing/дубликат/порядок).

## Границы
Только `packages/contracts/src/load-order.ts` (+ экспорт в `index.ts`) и тесты. `BlockContract.ts` не трогать. Ветка `grok/resolve-load-order`.
