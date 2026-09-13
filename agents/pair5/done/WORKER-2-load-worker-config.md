# WORKER-2 — loadWorkerConfig: конфигурация воркера из окружения

> Полоса `pair5` (пакет `apps/worker`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> **Полоса впервые выходит в работу** — её аккаунты Antigravity были неисправны с самого начала.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 п.6 (Event bus / outbox).
> `parse-duration.ts` (принят, `parseDuration`) и `index.ts` ядра — НЕ менять, только импортировать.

- **Пакет:** `apps/worker`
- **Новый файл:** `apps/worker/src/worker-config.ts`
- **Тесты:** `apps/worker/tests/worker-config.test.ts`
- **Экспорт:** дополнить `apps/worker/src/index.ts` (одной строкой, как уже сделано для `parseDuration`).

Воркер запускается стабом и ничего не знает о своих настройках. Нужна чистая функция, которая
превращает переменные окружения в проверенный конфиг: сколько задач тянуть за раз, как часто опрашивать
очередь, сколько параллельно обрабатывать.

## Переиспользовать (не дублировать!)
`parseDuration` из `./parse-duration.js` — для интервалов. Свой разбор длительностей писать запрещено.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export interface WorkerConfig {
  readonly pollIntervalMs: number;   // как часто опрашивать очередь
  readonly batchSize: number;        // сколько записей брать за раз
  readonly concurrency: number;      // сколько обрабатывать параллельно
  readonly shutdownGraceMs: number;  // сколько ждать при остановке
}

export function loadWorkerConfig(env: unknown): Result<WorkerConfig, ValidationError>;
```

## Требования (тестер проверяет их)
1. `env` не объект / null / массив → `err(field:'env', reason:'invalid_type')`. Prototype-safe: читать только
   собственные ключи через `Object.prototype.hasOwnProperty.call`. **Не читать `process.env` внутри функции** —
   источник передаётся параметром, иначе тесты станут зависеть от машины.
2. Ключи и значения по умолчанию (когда ключ отсутствует или пустая строка):
   | Ключ | По умолчанию | Разбор |
   |---|---|---|
   | `KRONA_WORKER_POLL_INTERVAL` | `5s` | через `parseDuration` |
   | `KRONA_WORKER_SHUTDOWN_GRACE` | `30s` | через `parseDuration` |
   | `KRONA_WORKER_BATCH_SIZE` | `50` | целое |
   | `KRONA_WORKER_CONCURRENCY` | `4` | целое |
3. Интервалы: значение не строка → `err(field:<ключ>, reason:'invalid_type')`. Ошибку `parseDuration`
   возвращать **как есть**, не переоборачивая.
4. Целые: строка вида `^[1-9]\d*$` (положительное, без ведущих нулей и знака), иначе
   `err(field:<ключ>, reason:'invalid_value')`. Разбор через `BigInt` с проверкой верхней границы,
   затем приведение — **никаких `parseInt`/`parseFloat`/`Number(строка)` напрямую по сырому вводу**.
5. Границы допустимого (нарушение → `err(field:<ключ>, reason:'out_of_range')`):
   - `pollIntervalMs`: от 100 до 3 600 000 (от 0.1 с до часа);
   - `shutdownGraceMs`: от 0 до 600 000;
   - `batchSize`: от 1 до 10 000;
   - `concurrency`: от 1 до 256.
6. `concurrency` не может превышать `batchSize` → `err(field:'KRONA_WORKER_CONCURRENCY', reason:'out_of_range')`
   (нет смысла запускать больше обработчиков, чем записей в пачке).
7. Возвращать **первую** ошибку. Без `throw` — только `Result`. Ошибка — только `{ field, reason }`,
   без отражения значения (в окружении бывают секреты).
8. Результат заморожен (`Object.freeze`), вход не мутируется.
9. Денег здесь нет, но `toFixed` и арифметики с плавающей точкой быть не должно.

## Гейт
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.
Тесты мутационно-чувствительные: пустой `env` даёт значения по умолчанию; каждый ключ по отдельности;
выход за границы сверху и снизу; `concurrency > batchSize`; мусорные значения (`'0'`, `'-1'`, `'007'`, `'1.5'`, `'abc'`);
ошибка `parseDuration` пробрасывается как есть.

## Границы
Только `apps/worker/src/worker-config.ts` (+ строка экспорта в `index.ts`) и тесты. Ветка `pair5/worker-config`.

## Отчёт о выполнении (кодер agy5-codex)

- **Ветка:** `pair5/worker-config`
- **Файлы:**
  - `apps/worker/src/worker-config.ts` (реализация `loadWorkerConfig`, интерфейс `WorkerConfig`)
  - `apps/worker/src/index.ts` (экспорт `loadWorkerConfig`, `WorkerConfig`)
- **Выполнено:**
  - Опубликована и экспортирована поверхность типов и сигнатура `loadWorkerConfig` (первый сигнальный коммит).
  - Реализована валидация входного параметра `env`: проверка на не-объект, `null`, массив (`{ field: 'env', reason: 'invalid_type' }`).
  - Prototype-safe доступ: использование `Object.prototype.hasOwnProperty.call`.
  - Значения по умолчанию для отсутствующих ключей и пустых строк `''` (`5s`, `30s`, `50`, `4`).
  - Интервалы разбираются через `parseDuration` из `./parse-duration.js`. При значении не строка — `{ field: <ключ>, reason: 'invalid_type' }`. Ошибки `parseDuration` пробрасываются без переоборачивания.
  - Целые числа валидируются по строгому regex `^[1-9]\d*$` (положительное число без ведущих нулей и знаков), парсятся через `BigInt` без сырого `parseInt/parseFloat/Number`, иначе `{ field: <ключ>, reason: 'invalid_value' }`.
  - Валидация диапазонов `out_of_range`:
    - `pollIntervalMs`: 100 .. 3 600 000;
    - `shutdownGraceMs`: 0 .. 600 000;
    - `batchSize`: 1 .. 10 000;
    - `concurrency`: 1 .. 256.
  - Инвариант `concurrency <= batchSize`: при превышении возвращается `{ field: 'KRONA_WORKER_CONCURRENCY', reason: 'out_of_range' }`.
  - Возвращается первая ошибка через `Result` (без исключений/throw), детали содержат только `{ field, reason }` без утечки значений.
  - Результат заморожен через `Object.freeze`, входной объект не мутируется.
  - Полный гейт пройден успешно: `npm run lint && npm run typecheck && npm test && npm run build` (0 ошибок, 3519 тестов зелёные).
  - Оркестрация: черновик Flash (high) + верификация и глубокий анализ краевых случаев Gemini Pro (high).
  - Файлы тестов не читались и не модифицировались согласно `PAIRED-TESTING.md`.
- **Спорные моменты:** отсутствуют, реализация строго соответствует спецификации контракта.
