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
