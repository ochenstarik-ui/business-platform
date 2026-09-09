# CFG-9 — parseKeyValueList: разбор строки key=value списка

> Полоса `pair2` (пакет `packages/config`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/kv-list.ts`
- **Тесты:** `packages/config/tests/kv-list.test.ts`

Разобрать строку вида `k1=v1,k2=v2` (напр. `LABELS`, `FEATURE_FLAGS` из env) в `Record<string,string>`.
Дополняет семью `env-*`; их не трогать.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export interface ParseKeyValueListOptions {
  readonly pairDelimiter?: string; // по умолчанию ','
  readonly kvDelimiter?: string;   // по умолчанию '='
}

export function parseKeyValueList(
  raw: string | undefined,
  opts?: ParseKeyValueListOptions,
): Result<Record<string, string>, ValidationError>;
```

## Требования (тестер проверяет их)
1. `undefined`/пустая строка/только пробелы → `ok({})`.
2. `'a=1,b=2'` → `ok({ a: '1', b: '2' })`.
3. Обрезка пробелов вокруг ключей и значений; пустые сегменты игнорируются (`'a=1,,b=2'` → `{a,b}`).
4. Пустое значение допускается: `'a='` → `ok({ a: '' })`.
5. Сегмент без разделителя kv (`'a=1,b'`) → `err(ValidationError { field:'kv', reason:'invalid_pair' })`.
6. Пустой ключ (`'=1'`) → `err(... reason:'empty_key')`.
7. Дубликат ключа → `err(... reason:'duplicate_key')` (строго, без last-wins).
8. Кастомные разделители через `opts` (например `pairDelimiter:';'`, `kvDelimiter:':'`).
9. Ошибка содержит только `{ field, reason }` (без отражения сырого ввода). Без `throw` — только `Result`.

## Важно: server-only
Импортирует `@krona/core` → серверный. Экспортировать только из `index.ts`, НЕ в `index.browser.ts`.
Если `eslint-plugin-boundaries` заблокирует импорт — построчный `eslint-disable boundaries/dependencies` как принято.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью (не заглушку).

## Границы
Только `packages/config/src/kv-list.ts` (+ экспорт в `index.ts`) и тесты. Ветка `pair2/kv-list`.
