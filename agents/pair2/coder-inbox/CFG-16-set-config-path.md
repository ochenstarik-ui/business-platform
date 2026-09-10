# CFG-16 — setConfigPath: иммутабельная запись значения по dot-пути

> Полоса `pair2` (пакет `packages/config`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/set-path.ts`
- **Тесты:** `packages/config/tests/set-path.test.ts`

Записать значение по dot-пути в **новый** объект, не мутируя исходный (пара к `getConfigPath`).
Чистая функция без `@krona/core`. Другие файлы не трогать.

## Сигнатура (кодер публикует первым коммитом)
```ts
export function setConfigPath<T extends Record<string, unknown>>(
  obj: T,
  path: string,
  value: unknown,
): T;
```

## Требования (тестер проверяет их)
1. `setConfigPath({}, 'a.b', 2)` → `{ a: { b: 2 } }`.
2. **Иммутабельность:** исходный `obj` НЕ мутируется; возвращается новый объект. Объекты вдоль пути клонируются
   (узлы не по пути можно сохранять по ссылке — structural sharing). `result !== obj`.
3. Промежуточные объекты создаются по мере необходимости.
4. Существующее значение перезаписывается; если путь проходит через не-объект — он заменяется объектом.
5. **Prototype-safe:** сегмент `__proto__`/`constructor`/`prototype` → no-op, вернуть `obj` без изменений.
6. Пустой/не-строковый `path` или `obj` не объект → вернуть `obj` без изменений.
7. `value` может быть любым (в т.ч. `undefined`/`null`/массив/объект) — записывается как есть.
8. Без `throw`. Чистая функция.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью (не заглушку).

## Границы
Только `packages/config/src/set-path.ts` (+ экспорт в `index.ts`; можно и `index.browser.ts`, `@krona/core` не нужен) и тесты. Ветка `pair2/set-path`.
