# CFG-2 — redactSecrets: безопасное логирование конфигов

> Полоса `pair2`. Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/redact.ts`
- **Тесты:** `packages/config/tests/redact.test.ts`
- **Экспорт:** в `packages/config/src/index.ts` (кодер)

Чистая функция, которая маскирует секреты в объекте перед логированием, чтобы
токены/пароли не утекали в логи.

## Сигнатура (кодер публикует первым коммитом)
```ts
export interface RedactOptions { keys?: readonly string[]; mask?: string; }
export function redactSecrets<T extends Record<string, unknown>>(input: T, opts?: RedactOptions): T;
```

## Требования (тестер проверяет их)
1. Маскирует значения по ключам (регистронезависимо), по умолчанию распознаёт
   типовые: `password`, `token`, `secret`, `apiKey`/`api_key`, `authorization`,
   `cookie`, `privateKey`/`private_key`, `accessKey`; `keys` **дополняет** список.
2. **Рекурсивно** по вложенным объектам и массивам объектов.
3. **Не мутирует вход** — возвращает новую структуру (глубокая копия затронутых
   веток); исходный объект остаётся неизменным (тестер проверяет).
4. Маска по умолчанию `"[REDACTED]"`, переопределяется `opts.mask`. Немаскируемые
   значения (не секреты) переносятся как есть.
5. Не падает на `null`/`undefined`/циклах — циклы не бесконечно (или явно не
   поддерживаются с понятным поведением; опиши в отчёте выбор).

## Проверка
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.
Тестер: вложенные секреты замаскированы, вход не изменён, кастомные ключи/маска,
несекретные поля целы.

## Границы
Только `redact.ts` + тесты + строка экспорта. `env.ts` и `theme/**` не трогать.
Ветка `pair2/redact-secrets`.
