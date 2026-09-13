> ПЕРЕДАНО с pair-5: её аккаунты (`agy5-codex`/`agy5-test`) отвечают `Error: Verification Required`
> и ни разу не работали. Задача лежала без движения трое суток. Полоса pair-5 не занята — коллизий нет.
> Ветку назвать `pair2/parse-duration`.

# WORKER-1 — parseDuration: разбор строки длительности в миллисекунды

> Полоса `pair2` (пакет `apps/worker`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `apps/worker`
- **Новый файл:** `apps/worker/src/parse-duration.ts`
- **Тесты:** `apps/worker/tests/parse-duration.test.ts`

Первая утилита воркера: разобрать человекочитаемую строку длительности (таймауты джоб,
интервалы расписаний из конфига) в миллисекунды. Это **парсер строк конфигурации** —
он НЕ дублирует `packages/core/src/time-scheduling.ts` (тот оперирует объектами `TimeInterval`,
а не парсит строки). Экспортировать из `apps/worker/src/index.ts`.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export function parseDuration(spec: string): Result<number, ValidationError>;
```

## Требования (тестер проверяет их)
1. `<целое><единица>`, единицы `ms|s|m|h|d`:
   `'500ms'`→500, `'30s'`→30000, `'5m'`→300000, `'2h'`→7200000, `'1d'`→86400000.
2. Регистронезависимость единицы (`'5M'`, `'2H'`), обрезка пробелов (`'  10s '`).
3. Только положительное целое значение; `0`, отрицательное или дробное (`'1.5h'`) → `err(ValidationError { field:'duration', reason:'invalid_value' })`.
4. Отсутствующая/неизвестная единица (`'100'`, `'5x'`) → `err(... reason:'invalid_unit')`.
5. Пустая строка/мусор/нестроковый ввод → `err(... reason:'invalid_duration')`.
6. Защита от переполнения: результат > `Number.MAX_SAFE_INTEGER` → `err(... reason:'overflow')`.
7. `Number()` допустим только для числовой величины (это НЕ деньги). Без `throw` — только `Result`.
   Ошибка содержит только коды `{ field, reason }`.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.
Если `eslint-plugin-boundaries` заблокирует импорт `@krona/core` — применить тот же приём,
что в `packages/config/src/*` (построчный `eslint-disable boundaries/dependencies` в начале файла).
Новый тип ошибки не изобретать — `ValidationError` из `@krona/core`.
**Реализуй полностью** (не заглушку): тестер проверяет все единицы и отказы.

## Границы
Только `apps/worker/src/parse-duration.ts` (+ строка экспорта в `index.ts`) и тесты.
`startWorker`/скелет не ломать. Ветка `pair2/parse-duration`.

## Отчёт кодера (agy2-codex)
- **Ветка:** `pair2/parse-duration`
- **Что сделано:**
  1. Опубликована сигнатура `parseDuration` в `apps/worker/src/parse-duration.ts` и экспорт в `apps/worker/src/index.ts` первым коммитом как сигнал тестеру (`feat(worker): add parseDuration surface`).
  2. Реализована функция `parseDuration(spec)` в `apps/worker/src/parse-duration.ts`:
     - Поддержка единиц `ms|s|m|h|d` с соответствующими множителями на `bigint`.
     - Регистронезависимость единиц (`5M`, `2H`), обрезка внешних пробелов (`  10s `).
     - Валидация только положительных целых чисел; `0`, отрицательные, дробные (`1.5h`, `0.5s`, `1,5h`), экспоненциальные формы возвращают `err(ValidationError { field: 'duration', reason: 'invalid_value' })`.
     - Отсутствующие (`100`, ` 30 `) или неизвестные единицы (`5x`, `10sec`, `5min`, `2hours`, `1day`, `100foo`, `10s extra`) возвращают `err(ValidationError { field: 'duration', reason: 'invalid_unit' })`.
     - Пустые строки, пробельные строки, нестроковый ввод, нечисловой мусор (`abc`, `s30`, `!@#$%`) и некорректный синтаксис (повторяющиеся знаки `--10s`, `10--s`, `++5m`, `--ms`) возвращают `err(ValidationError { field: 'duration', reason: 'invalid_duration' })`.
     - Защита от переполнения: результат > `Number.MAX_SAFE_INTEGER` возвращает `err(ValidationError { field: 'duration', reason: 'overflow' })`.
     - Безопасное приведение через `Number(totalMs)` только для финального целого числа миллисекунд (не деньги).
     - Функция никогда не бросает исключений (`try/catch`), ошибки содержат только `{ field, reason }` без отражения чувствительных данных.
  3. Пройдена двухмодельная оркестрация: черновик Flash (high) + аудит/доработка краевых случаев Gemini Pro (high).
  4. Пройден полный локальный гейт: `npm run lint` (0 errors, 0 warnings), `npm run typecheck` (ok), `npm run build` (все пакеты собраны успешно), `npm test` (все 120 файлов тестов, включая 28 тестов `parse-duration.test.ts`, зелёные, 0 фейлов).
- **Спорные моменты:** отсутствуют, все требования спецификации и тесты тестера выполнены в полном объёме.
