# FND-CONTRACT-2 (grok) — validateBlockManifest: рантайм-валидация манифеста блока

> Исполнитель — **grok** (solo: реализация + тесты в одном заходе, ветка `grok/*`).
> Делать **после** `FND-CONTRACT-1` (resolveModuleLoadOrder) — sibling по Module Loader.
> Пакет `packages/contracts`. Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 (Module Loader).
> Работает поверх `BlockManifest` из `packages/contracts/src/BlockContract.ts` (НЕ менять — только читать типы).
> Пара-6 не поднята — задачу ведёт grok.

- **Пакет:** `packages/contracts`
- **Новый файл:** `packages/contracts/src/validate-manifest.ts`
- **Тесты:** `packages/contracts/tests/validate-manifest.test.ts`
- **Экспорт:** дополнить `packages/contracts/src/index.ts`.

Первая рантайм-проверка манифеста: провалидировать произвольный объект как `BlockManifest`
(тип уже есть в `BlockContract.ts`, см. `docs/109-PLATFORM-BLOCK-CONTRACT.md` §3).
Нужна, чтобы блок мог безопасно самозарегистрироваться по манифесту.

## Сигнатура
```ts
import { type Result, ValidationError } from '@krona/core';
import { type BlockManifest } from './BlockContract.js';

export function validateBlockManifest(input: unknown): Result<BlockManifest, ValidationError>;
```

## Требования (покрыть тестами)
1. Не-объект / null → `err(ValidationError { field:'manifest', reason:'invalid_type' })`.
2. Обязательные непустые строки: `id`, `name`. Обязательные массивы строк: `dependencies`, `permissions`, `entities`.
   Отсутствие/неверный тип → `err(... field:<имя>, reason:'required'|'invalid_type')`.
3. `id` в формате reverse-DNS `ru.krona.<segment>` (строчные буквы/цифры/точки, ≥3 сегментов) — иначе `reason:'invalid_id'`.
4. Необязательные массивы строк, если присутствуют: `optionalDependencies`, `configurableEntities`,
   `eventsEmitted`, `eventsConsumed` — неверный элемент → `reason:'invalid_type'`.
5. `promoteTargets`, если присутствует: массив объектов `{ target, label, command }` — все непустые строки;
   `target` в формате `<block>.<Entity>`; повтор `target` → `reason:'duplicate_promote_target'`.
6. Каждый элемент `configurableEntities` обязан входить в `entities` → иначе `reason:'unknown_configurable_entity'`.
7. Успех → `ok(input as BlockManifest)`. Возвращать **первую** найденную ошибку. Без `throw` — только `Result`.
8. Ошибка содержит только `{ field, reason }` — без отражения сырого ввода. Prototype-safe (не читать из прототипа).

## Гейт
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.
Если `eslint-plugin-boundaries` заблокирует импорт `@krona/core` — построчный `eslint-disable boundaries/dependencies`
как принято в других пакетах. Новый тип ошибки не изобретать — `ValidationError` из `@krona/core`.
**Реализуй полностью** (не заглушку): тесты мутационно-чувствительные на все ветки отказа + успех.

## Границы
Только `packages/contracts/src/validate-manifest.ts` (+ строка экспорта в `index.ts`) и тесты.
`BlockContract.ts` и `load-order.ts` не трогать. Ветка `grok/validate-manifest`.
