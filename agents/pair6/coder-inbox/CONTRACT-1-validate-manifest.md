# CONTRACT-1 — validateBlockManifest: рантайм-валидация манифеста блока

> Полоса `pair6` (пакет `packages/contracts`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/contracts`
- **Новый файл:** `packages/contracts/src/validate-manifest.ts`
- **Тесты:** `packages/contracts/tests/validate-manifest.test.ts`

Первая рантайм-проверка для `@krona/contracts`: провалидировать произвольный объект как
`BlockManifest` (тип уже есть в `BlockContract.ts`, см. docs/109-PLATFORM-BLOCK-CONTRACT §3).
Нужен, чтобы блок мог безопасно самозарегистрироваться по манифесту. `BlockContract.ts` НЕ менять — только читать типы.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';
import { type BlockManifest } from './BlockContract.js';

export function validateBlockManifest(input: unknown): Result<BlockManifest, ValidationError>;
```

## Требования (тестер проверяет их)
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
8. Ошибка содержит только `{ field, reason }` — без отражения сырого ввода.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.
Если `eslint-plugin-boundaries` заблокирует импорт `@krona/core` — построчный `eslint-disable boundaries/dependencies`
как принято в других пакетах. Новый тип ошибки не изобретать — `ValidationError` из `@krona/core`.
**Реализуй полностью** (не заглушку): тестер проверяет все ветки отказа и успешный случай.

## Границы
Только `packages/contracts/src/validate-manifest.ts` (+ строка экспорта в `index.ts`) и тесты.
`BlockContract.ts` и прочие файлы не трогать. Ветка `pair6/validate-manifest`.
