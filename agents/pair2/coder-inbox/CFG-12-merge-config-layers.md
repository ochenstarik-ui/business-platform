# CFG-12 — mergeConfigLayers: глубокое слияние слоёв конфигурации

> Полоса `pair2` (пакет `packages/config`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/merge-layers.ts`
- **Тесты:** `packages/config/tests/merge-layers.test.ts`

Композиционная утилита: слить несколько слоёв конфигурации (defaults ← file ← env) в один объект.
Чистая функция без валидации — `@krona/core` НЕ нужен. `env-*`, `kv-list`, `cors-origins` не трогать.

## Сигнатура (кодер публикует первым коммитом)
```ts
export function mergeConfigLayers(
  ...layers: ReadonlyArray<Record<string, unknown>>
): Record<string, unknown>;
```

## Требования (тестер проверяет их)
1. Нет слоёв / все пустые → `{}`.
2. Скаляры: более поздний слой переопределяет более ранний (last-wins).
3. Вложенные **простые объекты** сливаются рекурсивно.
4. Массивы **заменяются** более поздним слоем целиком (не конкатенируются, не сливаются поэлементно).
5. Значение `undefined` в более позднем слое **не** переопределяет (пропускается, остаётся раннее). `null` — переопределяет (явный null).
6. Не-простые значения (Date, экземпляры классов, функции) трактуются как скаляры — заменяются, не сливаются.
7. **Защита от prototype-pollution:** ключи `__proto__`, `constructor`, `prototype` игнорируются (не сливаются).
8. Входные объекты НЕ мутируются (возвращается новый объект, вложенные — новые). Без `throw`.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью (не заглушку).

## Границы
Только `packages/config/src/merge-layers.ts` (+ экспорт в `index.ts`; т.к. `@krona/core` не импортируется, можно и в `index.browser.ts`, но не обязательно) и тесты. Ветка `pair2/merge-layers`.
