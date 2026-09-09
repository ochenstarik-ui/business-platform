# API-9 — securityHeaders: единый набор защитных заголовков ответа

> Полоса `pair3`. Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/security-headers.ts`
- **Тесты:** `apps/api/tests/security-headers.test.ts`

Чистая функция, возвращающая стандартный набор защитных HTTP-заголовков для
каждого ответа API (defense-in-depth против MIME-sniffing, clickjacking, утечки
referrer). Как это подключат в `server.ts` — отдельная задача; здесь только
чистая функция + тесты. **`server.ts` не трогать.**

## Сигнатура (кодер публикует первым коммитом)
```ts
export interface SecurityHeaderOptions {
  /** Добавить Strict-Transport-Security. По умолчанию false: TLS терминируется на прокси. */
  readonly hsts?: boolean;
}
export function securityHeaders(options?: SecurityHeaderOptions): Record<string, string>;
```

## Требования (тестер проверяет их)
1. Всегда присутствуют и точны по значению:
   - `X-Content-Type-Options: nosniff`
   - `X-Frame-Options: DENY`
   - `Referrer-Policy: no-referrer`
   - `Cross-Origin-Resource-Policy: same-origin`
   - `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`
   - `X-DNS-Prefetch-Control: off`
2. `Strict-Transport-Security` присутствует **только** при `hsts: true`, со значением
   `max-age=...; includeSubDomains` где `max-age >= 15552000` (180 дней); при `hsts` не заданном/`false` — заголовка нет.
3. Детерминированность: без аргументов набор стабилен; значения не зависят от окружения/ввода.
4. Каждый вызов возвращает новый объект (вызывающий может мутировать без побочных эффектов на следующий вызов).
5. Без `throw`, без чтения `process.env`, без побочных эффектов (чистая функция).

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.
**Реализуй тело полностью** (не заглушку): тестер проверяет реальные значения заголовков.

## Границы
Только `apps/api/src/security-headers.ts` + тесты. `server.ts` и прочие модули не трогать.
Ветка `pair3/security-headers`.

## Отчёт кодера (2026-09-09)
- **Ветка:** `pair3/security-headers`
- **Что сделано:**
  1. Опубликована и запушена сигнатура функции `securityHeaders(options?: SecurityHeaderOptions): Record<string, string>` и интерфейса `SecurityHeaderOptions` в `apps/api/src/security-headers.ts` (первый сигнал тестеру).
  2. Полностью реализовано рабочее тело функции `securityHeaders`:
     - Всегда возвращаются базовые защитные заголовки:
       - `X-Content-Type-Options: nosniff`
       - `X-Frame-Options: DENY`
       - `Referrer-Policy: no-referrer`
       - `Cross-Origin-Resource-Policy: same-origin`
       - `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`
       - `X-DNS-Prefetch-Control: off`
     - При `options?.hsts === true` добавляется заголовок `Strict-Transport-Security: max-age=15552000; includeSubDomains` (180 дней, `max-age >= 15552000`).
     - При отсутствии `hsts` или `hsts: false` заголовок `Strict-Transport-Security` отсутствует.
     - Функция является чистой: возвращает новый независимый объект при каждом вызове (мутация результата не влияет на последующие вызовы), детерминирована, не содержит `throw`, не читает `process.env`, не имеет побочных эффектов.
  3. Соблюдены границы: изменён только `apps/api/src/security-headers.ts`, `server.ts` и другие модули не модифицировались.
- **Локальные проверки (гейт):**
  - `npm run lint` — зелёный (0 ошибок).
  - `npm run typecheck` (`tsc --build`) — зелёный (0 ошибок во всех пакетах).
  - `npm test` (`vitest run`) — зелёный (73 test files passed, 1 skipped, 1246 passed, 0 failed).
  - `npm run build` (`turbo run build`) — зелёный (все 15 пакетов собраны успешно).
- **Спорные моменты:**
  - Отсутствуют. Требования спецификации выполнены в точности.

## Отчёт о приёмке (тестировщик agy3-test)

- **Ветка:** `pair3/security-headers`
- **Тесты:** `apps/api/tests/security-headers.test.ts` (27 тестов, полное покрытие требований API-9: точные базовые заголовки X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Cross-Origin-Resource-Policy, Content-Security-Policy, X-DNS-Prefetch-Control, включение Strict-Transport-Security с директивами max-age >= 15552000 и includeSubDomains только при hsts: true, отсутствие HSTS при false/undefined, детерминированность, возврат нового независимого объекта при каждом вызове, отсутствие зависимостей от process.env и отсутствие выбросов исключений).
- **Результаты прогона гейта:**
  - `npm run lint` — ОК (0 ошибок).
  - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок во всех пакетах).
  - `npm test` (`vitest run`) — ОК (74 test files passed, 1 skipped, 1273 passed, 0 failed).
    - `apps/api/tests/security-headers.test.ts` — 27/27 passed.
  - `npm run build` (`turbo run build`) — ОК (все 15 пакетов monorepo собраны успешно).
  - `npm run test:boundaries` — ОК (4/4 passed).
- **Дисциплина ролей:**
  - Тестировщик владеет исключительно `tests/**` (`apps/api/tests/security-headers.test.ts`).
  - Файлы реализации `src/**` не просматривались и не изменялись.
- **Статус:** Всё зелёное (0 фейлов, реальный запуск гейта, заглушек нет). Перенесено в `agents/pair3/done/`.
