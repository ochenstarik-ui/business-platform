# CFG-4 — parseDatabaseUrl: разбор и валидация строки подключения к БД

> Полоса `pair2` (пара-2). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> ⚠️ Реализуй ПОЛНОСТЬЮ (не заглушку) — до зелёного `npm test` до переноса в review.
> `Result`/`ValidationError` брать из `@krona/core` (пакетный импорт), НЕ из `../../core/dist/*`.

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/database-url.ts`
- **Тесты:** `packages/config/tests/database-url.test.ts`
- **Экспорт:** в `packages/config/src/index.ts` (кодер)

Разбирает строку подключения PostgreSQL в структурированные части с валидацией.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core'; // или тип ошибки, принятый в config
export interface DatabaseUrlParts {
  scheme: string; host: string; port: number; database: string; user?: string;
  // пароль НЕ включать в структуру результата (секрет)
  params: Record<string, string>;
}
export function parseDatabaseUrl(url: string): Result<DatabaseUrlParts, ValidationError>;
```

## Требования (тестер проверяет их)
1. Валидная `postgres://user:pass@host:5432/dbname?sslmode=require` → части заполнены,
   `port` число, `params` из query. Схемы `postgres`/`postgresql` принимать.
2. **Пароль НЕ попадает** ни в результат, ни в `ValidationError`/сообщения об ошибке
   (тестер проверяет, что пароль из входной строки нигде не «протекает» в выводе).
3. Отсутствие хоста/БД, неверная схема, нечисловой порт, битый URL → `ValidationError`
   (без throw). Порт по умолчанию `5432`, если не указан.
4. Не зависеть от окружения; чистая функция.

## Проверка
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.

## Границы
Только `database-url.ts` + тесты + строка экспорта. `env.ts`/`env-typed.ts`/`theme/**`
не трогать (env-typed сейчас в работе у пары-3 — не пересекаться). Ветка `pair2/database-url`.
