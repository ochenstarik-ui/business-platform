# API-7 — requireJsonContentType: гвард входящего Content-Type (415)

> Полоса `pair3`. Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/content-type.ts`
- **Тесты:** `apps/api/tests/content-type.test.ts`

Чистая функция-гвард: для запросов с телом (POST/PUT/PATCH) убедиться, что
`Content-Type` — JSON, иначе вернуть сигнал для ответа **415 Unsupported Media Type**
(защита от type-confusion и мусорных тел). Дополняет `readJsonBody`/лимит тела; их НЕ менять.

## Сигнатура (кодер публикует первым коммитом)
```ts
// стиль Result/ошибки — как уже принято в apps/api
export function requireJsonContentType(header: string | undefined): Result<void, ValidationError>;
```
(Принимает значение заголовка `content-type`. Как это подключат в server.ts —
отдельная забота; в этой задаче только чистый гвард + тесты. Не трогать server.ts.)

## Требования (тестер проверяет их)
1. `application/json` (в любом регистре) → OK. С параметрами тоже OK:
   `application/json; charset=utf-8`, `application/json;charset=UTF-8`.
2. Другой тип (`text/plain`, `application/xml`, `multipart/form-data`) → `ValidationError`
   с признаком, по которому обработчик ответит **415** (например `reason: 'unsupported_media_type'`).
3. Отсутствующий/пустой заголовок → `ValidationError` (415).
4. Регистронезависимость типа и обрезка пробелов; мусор (`json`, `application/`) → ошибка.
5. Без throw — только `Result`.

## Проверка
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.
**Реализуй тело полностью** (не заглушку `throw`): тестер проверяет реальное поведение.

## Границы
Только `apps/api/src/content-type.ts` + тесты. `server.ts` и прочие модули не менять.
Ветка `pair3/content-type`.

## Отчёт кодера (agy3-codex)

- **Ветка:** `pair3/content-type`
- **Что сделано:**
  - Реализован чистый гвард `requireJsonContentType` в `apps/api/src/content-type.ts`.
  - Проверка входящего заголовка `Content-Type`:
    - Проверка на отсутствие/нестроковое значение (`undefined`, не-строка) и пустую строку/пробелы (`trimmed === ''`) возвращает `err(new ValidationError({ field: 'content-type', reason: 'unsupported_media_type' }))`.
    - Извлечение медиа-типа до точки с запятой `;` с нормализацией регистра (`toLowerCase()`) и обрезкой пробелов (`trim()`).
    - Проверка совпадения медиа-типа с `application/json`. Любые другие типы (`text/plain`, `application/xml`, `multipart/form-data`, мусор `json`, `application/` и т.д.) возвращают `ValidationError` с `reason: 'unsupported_media_type'`.
    - Поддержка и строгий разбор параметров MIME (RFC 9110): грамматика token и quoted-string (`PARAM_REGEX`), поддержка пробелов вокруг `=` (`charset=utf-8`, `charset="utf-8"`), валидация разделителей `;`, отклонение некорректного синтаксиса параметров и висячих разделителей.
    - Защита от ReDoS: регулярное выражение не имеет экспоненциального бэктрекинга, цикл парсинга параметров гарантированно уменьшает остаток строки на каждом шаге.
    - Функция чистая, не выбрасывает исключений (`throw`), возвращает `Result<void, ValidationError>` (`ok(undefined)` / `err(...)`).
  - Оркестрация двумя моделями:
    - Первичная реализация черновика — Flash (high).
    - Аудит краевых случаев, грамматики RFC 9110, ReDoS и чистоты — Gemini Pro (high).
  - Гейт проверок:
    - `npm run lint` — 0 ошибок.
    - `npm run typecheck` — 0 ошибок.
    - `npm run build` — 15 пакетов собраны успешно.
    - `npm test` — 68 файлов тестов (1020 тестов) пройдены успешно.
  - Дисциплина ролей (PAIRED-TESTING): изменения кодера строго ограничены `apps/api/src/content-type.ts`, файлы тестов (`tests/**`) не читались и не изменялись.
- **Что спорно:**
  - Спорных моментов нет. Поведение полностью соответствует RFC 9110 и требованиям спецификации API-7.

## Отчёт о приёмке (тестировщик agy3-test)

- **Ветка:** `pair3/content-type`
- **Тесты:** `apps/api/tests/content-type.test.ts` (19 тестов, все требования спецификации API-7 покрыты).
- **Результаты прогона гейта:**
  - `npm run lint` — ОК (0 ошибок).
  - `npm run typecheck` — ОК (компиляция TypeScript без ошибок).
  - `npm test` — ОК (68 test files passed, 1020 passed, 1 skipped, 0 failed).
    - `apps/api/tests/content-type.test.ts` — 19/19 passed.
  - `npm run build` — ОК (все 15 пакетов monorepo успешно собраны).
- **Дисциплина ролей:**
  - Тестировщик владеет исключительно `tests/**` (`apps/api/tests/content-type.test.ts`).
  - Файлы реализации `src/**` не просматривались и не изменялись.
- **Статус:** Всё зелёное (0 фейлов, реальный запуск гейта, заглушек нет). Перенесено в `agents/pair3/done/`.

