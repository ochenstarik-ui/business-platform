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

## Отчёт о выполнении (кодер agy2-codex)

- **Ветка:** `pair2/get-path`
- **Файлы:**
  - `packages/config/src/get-path.ts`
  - `packages/config/src/index.ts`
  - `packages/config/src/index.browser.ts`

- **Выполнено:**
  1. **Публикация сигнатуры (поверхность, коммит `cf99e77`):**
     - Объявлена сигнатура `export function getConfigPath<T = unknown>(obj: unknown, path: string, defaultValue?: T): T | undefined`.
     - Добавлены экспорты в серверную (`packages/config/src/index.ts`) и клиентскую (`packages/config/src/index.browser.ts`) точки входа.
     - Первый коммит опубликован и отправлен в ветку `pair2/get-path` как сигнал тестировщику.
  2. **Реализация `getConfigPath` по спецификации CFG-15 (коммит `44c04da`):**
     - Чтение значений по dot-пути с поддержкой значения по умолчанию (`getConfigPath(cfg, 'server.port', 8080)`).
     - Обработка невалидных входных данных: не-строка, пустой путь `''`, `obj` не объект (включая `null`, примитивы) → возвращает `defaultValue`.
     - Безопасная навигация: проход через не-объекты или значения, не являющиеся объектами/функциями, возвращает `defaultValue`.
     - Собственные свойства: обращение через `Object.prototype.hasOwnProperty.call(current, segment)` исключает чтение свойств из цепочки прототипов.
     - Prototype-safety: сегменты `__proto__`, `constructor`, `prototype` на любом уровне пути трактуются как «не найдено» и возвращают `defaultValue`.
     - Сохранение валидных falsy-значений: `null`, `0`, `''`, `false` возвращаются как есть; явный `undefined` на целевом пути заменяется на `defaultValue`.
     - Чистая функция без мутаций входных параметров и без `throw` (чтение защищено блоком `try/catch` на случай выброса исключений геттерами).
     - Нулевые внешние зависимости, без `@krona/core`.
  3. **Оркестрация двумя моделями:**
     - Черновик реализации: Flash (high).
     - Доработка, аудит краевых случаев и чистоты инвариантов: Gemini Pro (high).
  4. **Гейт качества:**
     - `npm run lint` — 0 ошибок.
     - `npm run typecheck` — 0 ошибок.
     - `npm test` — 98 test files passed (2111 tests passed, 0 failed, 1 skipped).
     - `npm run build` — 15/15 пакетов собраны успешно.
  5. **Соблюдение границ ролей:**
     - Изменения производились строго в `packages/config/src/**`.
     - Файлы тестов в `tests/**` не исследовались и не изменялись.

- **Спорные моменты:**
  - Отсутствуют. Спецификация CFG-15 выполнена полностью.

## Отчёт о приёмке (тестировщик agy2-test)

- **Ветка:** `pair2/get-path`
- **Проверено:**
  1. Чтение значений по dot-пути (верхний уровень, вложенные объекты, глубокая вложенность, типизация различных типов листьев: string, boolean, bigint, object, array, null).
  2. Отсутствующий путь возвращает `defaultValue` (или `undefined`, если дефолт не задан).
  3. Путь, проходящий через не-объект (числа, строки, булевы флаги, `null`, `undefined`, `bigint`, `symbol`) → `defaultValue`.
  4. Пустой путь / не-строка / `obj` не объект → `defaultValue`.
  5. Чтение **только собственных** свойств (`Object.prototype.hasOwnProperty`), отсутствие доступа к цепочке прототипов и встроенным методам `Object.prototype`, поддержка `Object.create(null)`.
  6. **Prototype-safe:** сегменты `__proto__`, `constructor`, `prototype` на любом уровне трактуются как «не найдено» → `defaultValue` (защита от prototype pollution).
  7. `undefined` по целевому пути возвращает `defaultValue`; falsy-значения (`null`, `0`, `-0`, `''`, `false`, `NaN`, `0n`) возвращаются как есть без подмены.
  8. Отсутствие исключений (`never throws`), иммутабельность входных данных, безопасная обработка массивов и некорректных путей.
- **Результаты прогона гейта:**
  - `npm run lint` — ОК (0 ошибок).
  - `npm run typecheck` — ОК (0 ошибок компиляции).
  - `npm test` — ОК (98 test files passed, 1 skipped; 2111 passed, 0 failed, 1 skipped).
    - `packages/config/tests/get-path.test.ts` — 37/37 passed.
  - `npm run build` — ОК (все 15 пакетов монорепозитория успешно собраны, FULL TURBO).
- **Границы:** Кодер изменял исключительно `packages/config/src/**` (`get-path.ts`, экспорт в `index.ts` и `index.browser.ts`), тестировщик — `packages/config/tests/**` (`get-path.test.ts`). Заглушки отсутствуют, реализация полная и работоспособная.
- **Статус:** Всё зелёное. Перенесено в `agents/pair2/done/`.
