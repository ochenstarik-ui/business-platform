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

## Отчёт о выполнении (кодер agy2-codex)

- **Ветка:** `pair2/bytes`
- **Файлы:**
  - `packages/config/src/bytes.ts`
  - `packages/config/src/index.ts`

- **Выполнено:**
  1. **Публикация сигнатуры (поверхность, коммит `a3593dc`):**
     - Объявлена и экспортирована функция `parseBytes(spec: string): Result<number, ValidationError>`.
     - Добавлен экспорт в server-only точку входа `packages/config/src/index.ts` (`export * from './bytes.js';`), `index.browser.ts` не затрагивался.
     - Первый коммит опубликован и отправлен в ветку `pair2/bytes` как сигнал тестировщику.
  2. **Реализация `parseBytes` по спецификации CFG-10 (коммит `985c63a`):**
     - Проверка типа и пустых строк: нестроковый ввод, пустая строка или строка из одних пробелов возвращают `err(ValidationError { field: 'bytes', reason: 'invalid_size' })`.
     - Разбор структуры: регулярное выражение извлекает числовую часть и единицу измерения с поддержкой произвольного количества пробелов между ними. При полном несоответствии структуры возвращается `err(ValidationError { field: 'bytes', reason: 'invalid_size' })`.
     - Валидация значения (числовой части):
       - Дробные значения (`.`, `,`, экспонента `e`/`E`) возвращают `err(ValidationError { field: 'bytes', reason: 'invalid_value' })`.
       - Отрицательные значения и ноль (`0`, `+0`, `00`) возвращают `err(ValidationError { field: 'bytes', reason: 'invalid_value' })`.
       - Некорректные целые числа (в т.ч. `<= 0`) возвращают `err(ValidationError { field: 'bytes', reason: 'invalid_value' })`.
     - Валидация единиц измерения:
       - Отсутствующая единица возвращает `err(ValidationError { field: 'bytes', reason: 'invalid_unit' })`.
       - Неизвестные единицы (включая не входящие в список `TB`, `PB`, `XB` и посторонние суффиксы) возвращают `err(ValidationError { field: 'bytes', reason: 'invalid_unit' })`.
       - Поддержка регистронезависимых единиц:
         - Десятичные: `B` (1), `KB` (1 000), `MB` (1 000 000), `GB` (1 000 000 000).
         - Двоичные: `KiB` (1 024), `MiB` (1 048 576), `GiB` (1 073 741 824).
     - Безопасные вычисления и переполнение:
       - Перемножение с использованием `BigInt` для исключения потери точности.
       - Проверка превышения `Number.MAX_SAFE_INTEGER` с возвратом `err(ValidationError { field: 'bytes', reason: 'overflow' })`.
       - Конвертация в безопасный `Number` на выходе.
     - Безопасность ошибок и чистый Result:
       - Функция ни при каких условиях не бросает исключений (`throw`), защищена блоками `try/catch`.
       - Ошибки содержат строго `{ field: 'bytes', reason }` без отражения пользовательского ввода.
  3. **Оркестрация двумя моделями:**
     - Черновик реализации подготовлен Flash (high).
     - Доработка и аудит краевых случаев, инвариантов и чистоты выполнены моделью Gemini Pro (high).
  4. **Гейт качества:**
     - `npm run lint` — 0 ошибок.
     - `npm run typecheck` — 0 ошибок.
     - `npm test` — все тесты пройдены успешно (85 test files passed, 1625 passed, 0 failed).
     - `npm run build` — все 15 пакетов собраны успешно.
  5. **Соблюдение границ ролей:**
     - Изменения производились строго в `packages/config/src/**`.
     - Файлы тестов не исследовались и не изменялись.
     - `index.browser.ts`, `env-*`, `kv-list` не модифицировались.

- **Спорные моменты:**
  - Отсутствуют. Все требования спецификации CFG-10 реализованы в точном соответствии.


## Отчёт о приёмке (тестировщик agy2-test)

- **Ветка:** `pair2/bytes`
- **Тесты:** `packages/config/tests/bytes.test.ts` (29 тестов, все требования спецификации CFG-10: разбор единиц B, KB, MB, GB, KiB, MiB, GiB, регистронезависимость, обрезка пробелов, валидация положительного целого, ошибки invalid_value, invalid_unit, invalid_size, overflow, отсутствие reflected-ввода и безопасность без исключений).
- **Результаты прогона гейта:**
  - `npm run lint` — ОК (0 ошибок).
  - `npm run typecheck` — ОК (компиляция TypeScript без ошибок).
  - `npm test` — ОК (86 test files passed, 1654 passed, 0 failed, 1 skipped).
    - `packages/config/tests/bytes.test.ts` — 29/29 passed.
  - `npm run build` — ОК (все 15 пакетов monorepo успешно собраны).
- **Границы:** Кодер изменял только `packages/config/src/**` (`bytes.ts` и экспорт в `index.ts`), тестер — `packages/config/tests/**` (`bytes.test.ts`). Реализация полная, заглушки отсутствуют.
- **Статус:** Всё зелёное. Перенесено в `agents/pair2/done/`.
