# CFG-7 — redactUrl: маскировать пароль в URL для безопасного логирования

> Полоса `pair2`. Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/redact-url.ts`
- **Тесты:** `packages/config/tests/redact-url.test.ts`

Дополняет `redactSecrets` (тот маскирует секретные **ключи в объектах**) для случая
**строки-URL**: чтобы строку подключения (`postgres://…`, `redis://…`) можно было
безопасно писать в логи, не раскрывая пароль. `redact.ts`, `database-url.ts`,
`redis-url.ts` НЕ трогать.

## Сигнатура (кодер публикует первым коммитом)
```ts
export function redactUrl(url: string, mask?: string): string;
```
(Чистая строковая функция; `@krona/core` не нужен. `mask` по умолчанию `'[REDACTED]'`.)

## Требования (тестер проверяет их)
1. Пароль в userinfo маскируется, структура сохраняется:
   `postgres://user:secret@host:5432/db` → `postgres://user:[REDACTED]@host:5432/db`.
2. Без имени пользователя: `redis://:secret@host:6379/0` → `redis://:[REDACTED]@host:6379/0`.
3. Query-параметры пароля маскируются: ключи `password`/`pass`/`pwd` (регистронезависимо)
   в query получают значение `mask`.
4. URL без пароля возвращается без изменений (идемпотентность на «чистом» URL).
5. Кастомный `mask` уважается (например `redactUrl(u, '***')`).
6. Нераспознаваемый/мусорный ввод (не-URL) возвращается **как есть**, без `throw`.
7. **Секрет не остаётся нигде в выводе:** тест обязан проверить, что исходный пароль
   отсутствует в результирующей строке (для случаев 1–3).
8. Функция чистая, детерминированная, без `throw` и побочных эффектов.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.
**Реализуй полностью** (не заглушку): тестер проверяет отсутствие секрета в выводе.

## Границы
Только `packages/config/src/redact-url.ts` (+ строка экспорта в `index.ts`) и тесты.
Не трогать `redact.ts`, `database-url.ts`, `redis-url.ts`, `env-*`.
Ветка `pair2/redact-url`.
