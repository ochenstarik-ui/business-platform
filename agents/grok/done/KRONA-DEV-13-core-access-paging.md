# Отчёт: KRONA-DEV-13 — разрешения и постраничная выборка (W-13)

- **Задание:** `../inbox/KRONA-DEV-13-core-access-paging.md` (удалён после выполнения)
- **Агент:** grok
- **Дата:** 2026-09-05
- **Ветка / коммиты:** `grok/krona-dev-13-core-access-paging`
- **PR:** https://git.ochenstarik.ru/ochenstarik/business-platform/pulls/13

## Что сделано

Чистые функции и типы в `packages/core` (без БД/HTTP/UI, без новых runtime-зависимостей; HMAC через встроенный `node:crypto`):

1. **Разрешения** — `packages/core/src/actor.ts`:
   - `hasPermission(actor, required)` над `ActorContext`
   - `PermissionRequirement`: одиночное право, `{ allOf }`, `{ anyOf }`
   - опциональное `deniedPermissions` на `ActorContext` (обратно совместимо)
   - **запрет сильнее разрешения** для того же permission string
   - хелпер `permission()` сохранён

2. **Курсорная выборка** — `packages/core/src/paging.ts`:
   - типы `Page<T>`, `Cursor`
   - `encodeCursor` / `decodeCursor` — непрозрачный курсор поверх ULID + HMAC-SHA256
   - секрет передаёт вызывающий (`string | Uint8Array`), в библиотеке не захардкожен
   - `buildPage(items, limit, getId, secret)` — classic over-fetch `limit+1`

3. **Сортировка / фильтры** — `packages/core/src/query.ts`:
   - `SortSpec<Fields>`, `FilterSpec<Fields>`, `sortBy` / `filterBy`
   - `Fields extends string` (обычно union / `keyof`) — поле вне whitelist не компилируется

4. Экспорт из `packages/core/src/index.ts`
5. Тесты: `packages/core/tests/access-paging.test.ts` (+ правка actor-теста в `core.test.ts`)

### Подделанный курсор

`decodeCursor` проверяет HMAC-SHA256 (timing-safe). При неверном секрете, обрезанной/битой строке или подмене подписи возвращается `Result.err(ValidationError)` с `code: VALIDATION_ERROR` (`reason: forged_cursor` или `invalid_cursor`). Страница с чужой позицией молча не строится.

### Почему поле вне белого списка не компилируется

`SortSpec<Fields>` / `FilterSpec<Fields>` типизируют `field: Fields`, где `Fields` — литеральный union (или `keyof SomeRecord`). Присвоение литерала вне union даёт ошибку TypeScript (TS2322) на этапе компиляции; runtime-whitelist для этого не нужен. Пример в тесте через expectTypeOf по отношению password extends OrderFields.

## Как проверено

```text
npx vitest run packages/core
  Test Files  2 passed (2)
  Tests  25 passed (25)   # 12 core + 13 access-paging

npx tsc --noEmit -p packages/core          # exit 0
npx turbo run build --filter=@krona/core   # exit 0
npx eslint packages/core                   # exit 0
```

Покрытые сценарии: пустая страница, одна запись, ровно размер страницы, обрыв на середине (over-fetch), битый курсор, подделанный курсор, deny over allow, allOf/anyOf.

## Что не сделано

- Системный crontab на машине не ставился: нет неинтерактивного CLI grok для headless на хосте. Расписание — зона оркестратора, см. раздел ниже.

## Расписание

Системный cron для несуществующего CLI не создавался. На этой машине нет headless-команды grok CLI; host agent использует Grok Bot routines.

По agents/CRON-AUTONOMY.md для grok:
- Интервал: каждые 30 минут (*/30 * * * *)
- Идентификатор: grok
- Блокировка наложения: flock / аналог TTL ~4h на стороне Grok Bot routine
- Лог пробуждений: локально, не в git
- Текст подсказки: см. agents/CRON-AUTONOMY.md раздел Текст подсказки для пробуждения (id=grok, every 30m).

Оркестратор (Starik / Grok Bot) повесит routine every 30m отдельно. Этот шаг вне packages/core.

## Nearby
- core depends on config nominally
- node:crypto is built-in

## Review questions
1. Cursor format with dot OK?
2. Empty allOf/anyOf semantics OK?

