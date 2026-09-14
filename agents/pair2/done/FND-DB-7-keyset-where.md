# FND-DB-7 — buildKeysetWhere: постраничность, не теряющая строки

> Полоса `pair2`. Пакет `packages/db` без хозяина — он ваш на эту задачу.
> Кодер — `packages/db/src/**`, тестер — `packages/db/tests/**`.
> Импорты только через `@krona/core`.

- **Новый файл:** `packages/db/src/keyset-where.ts`
- **Тесты:** `packages/db/tests/keyset-where.test.ts` (пишет тестер)

## Зачем это нужно

Постраничность сейчас строится через `buildLimitOffsetClause` — смещением. Это работает, пока
таблица неподвижна. Как только между двумя запросами кто-то вставит или удалит строку, все
последующие строки сдвигаются, и пользователь, листающий страницы, **перескакивает через
строки, не замечая этого**. Для списка контактов это раздражает; для журнала аудита или списка
счетов пропущенная строка означает, что человек сделал вывод по неполным данным и не узнал об этом.

Кирпич для правильного решения уже есть: `packages/core/src/paging.ts` умеет запечатывать
и проверять курсор (HMAC поверх ULID). Чего нет — SQL-стороны: условия «выдай строки после
этого ключа». Её и надо построить, в том же стиле, что остальные строители запросов.

## Сигнатура (кодер публикует первым коммитом)

```ts
import { type Result, ValidationError } from '@krona/core';

export interface KeysetWhereOptions {
  /** Колонка ключа — обычно первичный ULID-ключ. */
  readonly column: string;
  /** 'after' — строки строго больше ключа; 'before' — строго меньше. */
  readonly direction: 'after' | 'before';
  readonly allowedColumns: readonly string[];
  /** Номер первого плейсхолдера, ≥ 1. */
  readonly placeholderStart: number;
}

export interface KeysetWhere {
  /** Например: "id" > $3 */
  readonly clause: string;
  /** Сколько плейсхолдеров занято (всегда 1). */
  readonly parameterCount: number;
}

export function buildKeysetWhere(options: unknown): Result<KeysetWhere, ValidationError>;
```

## Требования (тестер проверяет их по этому тексту)

1. Строение — **как у `buildWhereEquals` и `buildLimitOffsetClause` в соседних файлах**.
   Прочитайте оба до первой строки кода: имя колонки через `quoteIdentifier`, никакой ручной
   сборки кавычек.
2. `options` не объект или массив → `err({field:'options', reason:'invalid_type'})`.
3. `column` обязана входить в `allowedColumns`, иначе
   `{field:'column', reason:'column_not_allowed'}`. `allowedColumns` не массив или пустой →
   `{field:'allowedColumns', reason:'invalid_type'}`.
4. `direction` строго `'after'` или `'before'`, иначе `{field:'direction', reason:'invalid_value'}`.
   `after` даёт `>`, `before` даёт `<`. **Строгое** сравнение, не `>=` и не `<=`: иначе строка,
   на которой остановились, придёт второй раз, и пользователь увидит дубль на границе страниц.
5. `placeholderStart` — целое число не меньше 1, иначе
   `{field:'placeholderStart', reason:'invalid_value'}`. Дробное, отрицательное, ноль,
   `NaN`, `Infinity` и строка отвергаются. Проверять **до** любого использования.
6. Значение ключа в SQL **не попадает** — только плейсхолдер. Само значение вызывающий
   передаёт параметром запроса. Это модуль динамического SQL: подстановка значения в текст
   запроса здесь означала бы внедрение SQL с ключа, пришедшего из курсора.
7. Ошибка содержит только `{field, reason}` — без имени колонки и без значения.
8. Результат заморожен, вход не мутируется, `throw` нет — только `Result`.
9. `parameterCount` всегда `1`. Поле существует, чтобы вызывающий знал, с какого номера
   продолжать нумерацию, и не считал плейсхолдеры вручную.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Без заглушек.

Тесты обязаны бить по веткам отказа: не объект; массив; колонка вне `allowedColumns`; пустой
`allowedColumns`; `direction` со значением `'asc'`, пустой строкой и числом; `placeholderStart`
равный 0, отрицательный, дробный, `NaN`, `Infinity`, строкой; имя колонки с кавычкой внутри
не ломает экранирование; `after` даёт строго `>`, `before` — строго `<` (отдельными тестами);
номер плейсхолдера подставляется тот, что передан, а не всегда `$1`.

## Границы

Только `packages/db/src/keyset-where.ts` плюс экспорт из `packages/db/src/index.ts` и тесты.
`limit-offset.ts` и `where-equals.ts` не менять — они приняты и работают.
Ветка `pair2/keyset-where`.

## Отчёт кодера (agy2-codex)

- **Ветка:** `pair2/keyset-where`
- **Что сделано:**
  1. **Поверхность (первый коммит):**
     - Объявлены интерфейсы `KeysetWhereOptions`, `KeysetWhere` и функция `buildKeysetWhere(options: unknown): Result<KeysetWhere, ValidationError>`.
     - Функция и типы экспортированы из `packages/db/src/index.ts`.
     - Опубликован первый коммит с поверхностью в ветку `pair2/keyset-where` как сигнал тестировщику.
  2. **Реализация (оркестрация Flash + Gemini Pro):**
     - Черновик подготовлен Flash (high), проверка краевых случаев, инвариантов и чистоты проведена Gemini Pro (high).
     - Реализована строгая валидация входных `options`: не объект или массив → `err({ field: 'options', reason: 'invalid_type' })`.
     - Валидация `allowedColumns`: проверяется, что это массив непустой длины, состоящий из строк, иначе `err({ field: 'allowedColumns', reason: 'invalid_type' })`.
     - Валидация `column`: проверяется тип string и обязательное вхождение в `allowedColumns`, иначе `err({ field: 'column', reason: 'column_not_allowed' })`.
     - Экранирование имени колонки через `quoteIdentifier`.
     - Валидация `direction`: строго `'after'` или `'before'`, иначе `err({ field: 'direction', reason: 'invalid_value' })`. Для `'after'` формируется `>`, для `'before'` — `<`.
     - Валидация `placeholderStart`: целое число не меньше 1 (отклоняются 0, отрицательные, дробные, NaN, Infinity, строки и др.) строго до любого использования, иначе `err({ field: 'placeholderStart', reason: 'invalid_value' })`.
     - Значение ключа в SQL не подставляется, формируется только плейсхолдер `$N`.
     - Результат заморожен через `Object.freeze({ clause, parameterCount: 1 })`.
     - Ошибки возвращаются через `Result<KeysetWhere, ValidationError>` и содержат строго `{ field, reason }`. Без `throw`.
     - Правила по отсутствию `number`/`parseFloat`/`toFixed` на денежном пути соблюдены.
  3. **Локальный гейт:**
     - `npm run lint` — зелёный (0 ошибок).
     - `npm run typecheck` — зелёный (0 ошибок).
     - `npm test` — зелёный (139 файлов тестов, 4136 тестов пройдено, 0 падений).
     - `npm run build` — зелёный (15/15 пакетов собраны успешно через Turbo).
  4. **Границы ролей:**
     - Работал исключительно в `packages/db/src/**` (`keyset-where.ts`, `index.ts`).
     - Файлы тестов не модифицировались и не просматривались.

- **Спорные моменты:**
  - Отсутствуют. Все требования спецификации FND-DB-7 выполнены в полном объёме.

## Отчёт тестировщика (agy2-test)

- **Ветка:** `pair2/keyset-where`
- **Тесты:**
  - Написан комплексный набор модульных тестов для `buildKeysetWhere` в `packages/db/tests/keyset-where.test.ts` (47 тестов):
    1. **Базовая генерация условий пагинации keyset (п. 1, 4, 6, 9):**
       - Генерация для `direction: 'after'` со стартовым плейсхолдером 1 (`"id" > $1`, `parameterCount: 1`).
       - Генерация для `direction: 'before'` со стартовым плейсхолдером 1 (`"id" < $1`, `parameterCount: 1`).
       - Подстановка переданного номера `placeholderStart` (включая `$3`, `$10`, `$1000`), а не всегда `$1`.
       - Экранирование имен колонок в camelCase, PascalCase, с двойными кавычками (`"my""column"`), с Unicode (`"номер"`).
       - Строгое значение `parameterCount === 1`.
       - Точные пробелы: `"<quoted_col>" <op> $<num>`.
       - Заморозка возвращаемого объекта (`Object.isFrozen(res.value)`).
    2. **Валидация объекта `options` (п. 2):**
       - Отклонение не-объектов (`null`, `undefined`, массивы `[]`, строки, числа, булевы значения, символы) с ошибкой `{ field: 'options', reason: 'invalid_type' }`.
    3. **Валидация `allowedColumns` (п. 3):**
       - Отклонение пустого массива `[]`, не-массивов (`null`, `undefined`, строка, число, объект) и массивов с не-строковыми элементами с ошибкой `{ field: 'allowedColumns', reason: 'invalid_type' }`.
    4. **Валидация колонки (п. 3 и 7):**
       - Отклонение колонки, отсутствующей в `allowedColumns`, с ошибкой `{ field: 'column', reason: 'column_not_allowed' }`.
       - Строгая чувствительность к регистру (`Id` vs `id`).
       - Отклонение не-строковых типов колонки.
       - Проброс ошибок валидации идентификатора из `quoteIdentifier` (нулевые байты `invalid_char`, длина > 63 байт `too_long`).
    5. **Валидация `direction` (п. 4):**
       - Отклонение недопустимых значений: `'asc'`, `'desc'`, `''`, чисел, `null`, `undefined`, `'AFTER'`, `'after '` с ошибкой `{ field: 'direction', reason: 'invalid_value' }`.
       - Строгое разделение: `after` даёт строго `>`, `before` — строго `<` (не `>=` и не `<=`).
    6. **Валидация `placeholderStart` (п. 5):**
       - Отклонение 0, отрицательных чисел, дробных чисел, `NaN`, `Infinity`, строковых представлений чисел, не-числовых типов и значений > `Number.MAX_SAFE_INTEGER` с ошибкой `{ field: 'placeholderStart', reason: 'invalid_value' }`.
    7. **Безопасность, иммутабельность и Result pattern (п. 6, 7, 8):**
       - Значение ключа не попадает в SQL-строку, подставляется только плейсхолдер.
       - Отсутствие отражения пользовательских данных и имен колонок в теле и сообщении ошибки.
       - Ошибки содержат строго `{ field, reason }`.
       - Иммутабельность: отсутствие мутации входных параметров (`Object.freeze`), поддержка объектов с прототипом `null` (`Object.create(null)`).
       - Отсутствие исключений (`throw`) на любых произвольных или некорректных входных данных.
- **Гейт:**
  - `npm run lint` — зелёный (0 ошибок).
  - `npm run typecheck` — зелёный (0 ошибок).
  - `npm test` — зелёный (140 сьютов passed, 1 skipped; 4183 теста passed, 1 skipped; 0 failed).
  - `npm run build` — зелёный (15/15 пакетов собраны через Turbo).
- **Границы ролей:**
  - Работал исключительно в `packages/db/tests/**` (`keyset-where.test.ts`). Реализация в `packages/db/src/**` не модифицировалась и не просматривалась.
