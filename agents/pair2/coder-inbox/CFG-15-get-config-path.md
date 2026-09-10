# CFG-15 — getConfigPath: безопасное чтение значения по dot-пути

> Полоса `pair2` (пакет `packages/config`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/get-path.ts`
- **Тесты:** `packages/config/tests/get-path.test.ts`

Прочитать значение из собранного конфига по dot-пути с дефолтом (`getConfigPath(cfg, 'server.port', 8080)`).
Пара к `mergeConfigLayers`/`applyEnvOverrides`. Чистая функция без `@krona/core`. Другие файлы не трогать.

## Сигнатура (кодер публикует первым коммитом)
```ts
export function getConfigPath<T = unknown>(
  obj: unknown,
  path: string,
  defaultValue?: T,
): T | undefined;
```

## Требования (тестер проверяет их)
1. `getConfigPath({ a: { b: 2 } }, 'a.b')` → `2`.
2. Отсутствующий путь → `defaultValue` (или `undefined`, если не задан).
3. Путь проходит через не-объект (`getConfigPath({a:1}, 'a.b')`) → `defaultValue`.
4. Пустой путь / не-строка / `obj` не объект → `defaultValue`.
5. Читаются **только собственные** свойства (`Object.prototype.hasOwnProperty`) — не из прототипа.
6. **Prototype-safe:** сегменты `__proto__`, `constructor`, `prototype` трактуются как «не найдено» → `defaultValue` (не читать прототип).
7. Значение `undefined`, лежащее по пути, возвращает `defaultValue`; значение `null`/`0`/`''`/`false` возвращается как есть (не подменяется дефолтом).
8. Без `throw`. Чистая, без мутаций.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью (не заглушку).

## Границы
Только `packages/config/src/get-path.ts` (+ экспорт в `index.ts`; можно и `index.browser.ts`, `@krona/core` не нужен) и тесты. Ветка `pair2/get-path`.
