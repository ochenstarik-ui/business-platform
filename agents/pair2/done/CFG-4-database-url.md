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

## Отчёт о выполнении (кодер agy2-codex)

- **Ветка:** `pair2/database-url`
- **Файлы:**
  - `packages/config/src/database-url.ts`
  - `packages/config/src/index.ts`

- **Выполнено:**
  1. **Сигнатура и публикация поверхности (первый коммит):**
     - Опубликованы интерфейс `DatabaseUrlParts` (`scheme`, `host`, `port`, `database`, `user?`, `params`) и сигнатура `parseDatabaseUrl(url: string): Result<DatabaseUrlParts, ValidationError>`.
     - Реэкспорт добавлен в `packages/config/src/index.ts`.
     - Опубликовано первым коммитом в ветке `pair2/database-url` в качестве сигнала тестеру.
  2. **Реализация `parseDatabaseUrl` по спецификации:**
     - Поддержка схем `postgres` и `postgresql` (регистронезависимо), остальные схемы возвращают `ValidationError` с `{ field: 'scheme', reason: 'invalid_scheme' }`.
     - Разбор хоста и порта: порт по умолчанию `5432` при отсутствии; строгая валидация порта как целого числа в диапазоне `1..65535` (нечисловой/пустой/выходящий за границы порт даёт `ValidationError` с `{ field: 'port', reason: 'invalid_port' }`).
     - Поддержка IPv6 адресов хоста в квадратных скобках `[::1]` с валидацией закрывающей скобки и порта `[::1]:5432`.
     - Извлечение базы данных: непустой первый сегмент пути, декодирование `decodeURIComponent`; запрет множественных сегментов и закодированных слэшей `%2F` (`invalid_database`).
     - Извлечение имени пользователя (`user`) без включения пароля.
     - Разбор query-параметров в `Record<string, string>` с декодированием ключей и значений; валидация корректности percent-encoding (битые последовательности вроде `%ZZ` возвращают `ValidationError` с `invalid_query`).
     - Исключение секретных параметров из query (`password`, `pass`, `pwd` регистронезависимо).
  3. **Безопасность и защита от утечки паролей (Requirement 2):**
     - Пароль отсекается на этапе разбора authority и гарантированно не попадает ни в структуру `DatabaseUrlParts`, ни в сообщения/детали `ValidationError`.
     - Поддерживаются любые спецсимволы в пароле (включая `#`, `@`, `:`, `%`, `&`, `!`, `~`, `$`, `^`), не ломая парсинг хоста, БД и параметров.
     - Сообщения и детали `ValidationError` содержат только технические идентификаторы (`field`, `reason`), без фрагментов исходной строки URL или пароля.
  4. **Инварианты и чистота функции:**
     - Чистая детерминированная функция, без side effects, без зависимости от `process.env`, системного времени, локали или часового пояса хоста.
     - Ошибки возвращаются через `err(new ValidationError(...))` без неперехваченных `throw`.
  5. **Оркестрация и локальная верификация:**
     - Архитектура и первичная реализация подготовлены Flash (high); аудит граничных условий, спецсимволов в credentials и валидации query-кодирования доработаны в режиме глубокого анализа.
     - Все тесты тестера `packages/config/tests/database-url.test.ts` и общий сьют успешно проходят (`npm test`: 72 test files passed, 1156 tests passed, 0 failed).
     - Пройдены проверки: `npm run lint`, `npm run typecheck`, `npm run build --workspace=@krona/config`.
     - Дисциплина `PAIRED-TESTING.md`: кодер работал строго в `packages/config/src/**`, файлы тестов не изменялись.

- **Спорные моменты:**
  - Неэкранированные спецсимволы в пароле (`#`, `@`) обрабатываются отделением authority от пути по первому `/` и хоста по последнему `@` перед портом, что предотвращает трактовку символа `#` в пароле как URL hash fragment.

## Отчёт о приёмке (тестировщик agy2-test)

- **Ветка:** `pair2/database-url`
- **Тесты:** `packages/config/tests/database-url.test.ts` (21 тест, все требования спецификации CFG-4 покрыты).
- **Результаты прогона гейта:**
  - `npm run lint` — ОК (0 ошибок).
  - `npm run typecheck` — ОК (компиляция TypeScript без ошибок).
  - `npm test` — ОК (72 test files passed, 1156 passed, 0 failed, 1 skipped).
    - `packages/config/tests/database-url.test.ts` — 21/21 passed.
  - `npm run build` — ОК (все 15 пакетов monorepo успешно собраны).
- **Границы:** Кодер изменял только `packages/config/src/**`, тестер — `packages/config/tests/**`. Заглушки отсутствуют.
- **Статус:** Всё зелёное. Перенесено в `agents/pair2/done/`.
