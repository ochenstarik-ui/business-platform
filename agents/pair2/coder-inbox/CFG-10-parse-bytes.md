# CFG-10 — parseBytes: разбор строки размера в байты

> Полоса `pair2` (пакет `packages/config`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/bytes.ts`
- **Тесты:** `packages/config/tests/bytes.test.ts`

Разобрать человекочитаемый размер (лимиты загрузки, размеры кэша из конфига) в число байт.
Аналог парсера длительности, но для размеров. `env-*`, `kv-list` не трогать.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export function parseBytes(spec: string): Result<number, ValidationError>;
```

## Требования (тестер проверяет их)
1. `<целое><единица>`, единицы (регистронезависимо):
   - десятичные: `B`→1, `KB`→1000, `MB`→1000000, `GB`→1000000000;
   - двоичные: `KiB`→1024, `MiB`→1048576, `GiB`→1073741824.
   Примеры: `'500B'`→500, `'1KB'`→1000, `'2MB'`→2000000, `'1KiB'`→1024, `'1MiB'`→1048576.
2. Обрезка пробелов (`'  10 MB '` и `'10MB'` эквивалентны; пробел между числом и единицей допустим).
3. Только положительное целое значение; `0`, отрицательное, дробное (`'1.5MB'`) → `err(ValidationError { field:'bytes', reason:'invalid_value' })`.
4. Отсутствующая/неизвестная единица (`'100'`, `'5XB'`) → `err(... reason:'invalid_unit')`.
5. Пустая строка/мусор/нестроковый ввод → `err(... reason:'invalid_size')`.
6. Переполнение: результат > `Number.MAX_SAFE_INTEGER` → `err(... reason:'overflow')`.
7. `Number()` только для числовой величины (это НЕ деньги). Без `throw` — только `Result`. Коды ошибок без reflected-ввода.

## Важно: server-only
Импортирует `@krona/core` → только `index.ts`, НЕ `index.browser.ts`; построчный `eslint-disable boundaries/dependencies` как принято.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.

## Границы
Только `packages/config/src/bytes.ts` (+ экспорт в `index.ts`) и тесты. Ветка `pair2/bytes`.
