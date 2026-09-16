# FND-API-45 — создать организацию с первым администратором: исполнитель плана

> Полоса `pair3`, пакет `apps/api` — свой для полосы. Ветка: `pair3/bootstrap-executor`.
> Кодер — только `apps/api/src/**` и строка `scripts` в `apps/api/package.json`,
> тестировщик — только `apps/api/tests/**`.

## Зачем

Кабинет поднят на домашнем сервере, но **войти в него некем**: нет ни одной организации
с администратором. План вставки уже есть — `buildBootstrapPlan` (FND-API-40/41) строит пять
вставок: `tenants`, `tenant_domains`, `roles`, `users`, `user_roles`. Но его **никто не вызывает**.

Нужно то, что этот план выполняет: одна команда создаёт организацию и первого
администратора, после чего можно войти по адресу организации, почте и паролю (FND-API-43/44).

Адрес организации при регистрации выдаётся **случайный** (решение владельца 2026-09-15) —
`generateTenantDomain` (FND-CORE-25).

Проверено поиском: `buildBootstrapPlan` вызывается только в своих проверках; регистрации
и команды создания организации в `apps/api/src` нет.

## Что сделать

### 1. Логика — `apps/api/src/db/bootstrap-run.ts`

```
export type BootstrapRunInput = Readonly<{
  tenantName: string;
  email: string;
  password: string;
  defaultLocale?: string;
}>;

export type BootstrapRunDeps = Readonly<{
  connect: () => Promise<SqlClient & { release(): void }>;
  hashPassword: (password: string) => Promise<string>;
  generateIds: () => BootstrapIds;
  generateDomain: () => string;
}>;

export type BootstrapRunResult = Readonly<{ tenantId: string; domain: string }>;

export const BOOTSTRAP_MAX_ATTEMPTS = 5;

export async function runBootstrap(
  input: BootstrapRunInput,
  deps: BootstrapRunDeps,
): Promise<Result<BootstrapRunResult, ValidationError>>;
```

Порядок:

1. Хеш пароля — `deps.hashPassword` **один раз**, до попыток.
2. Попытка: новые `deps.generateIds()` и `deps.generateDomain()`, затем `buildBootstrapPlan`.
   Отказ плана (неверное название, почта, пароль по политике, локаль) — вернуть его как есть,
   **в базу не подключаться**. Проверка плана идёт до первого `connect`.
3. Одна транзакция: `BEGIN`;
   `SELECT set_config('app.tenant_id', $1, true)` с `tenantId` из плана — как в
   `transaction.ts`, чтобы вставки прошли политики `FORCE ROW LEVEL SECURITY`
   и без роли суперпользователя; затем пять вставок плана **по порядку и с их параметрами**;
   `COMMIT`. Любая ошибка — `ROLLBACK`, соединение освобождается в любом случае.
4. Ошибка PostgreSQL `23505` по ограничению `tenant_domains_pkey` — адрес уже занят:
   новая попытка с **новыми** адресом и идентификаторами. Не больше `BOOTSTRAP_MAX_ATTEMPTS`
   попыток; исчерпаны — `{ field: 'domain', reason: 'exhausted' }`.
5. Любая другая ошибка базы — пробросить исключение без повторов.
6. Успех — `{ tenantId, domain }`.

### 2. Команда — `apps/api/src/db/bootstrap-cli.ts`

- Подключение — клиент `pg` к `MIGRATION_DATABASE_URL`; нет ключа — ошибка и выход с кодом 1.
- `BOOTSTRAP_TENANT_NAME`, `BOOTSTRAP_ADMIN_EMAIL`, необязательный `BOOTSTRAP_DEFAULT_LOCALE` —
  из окружения.
- **Пароль — только из стандартного ввода**, первая строка без завершающего перевода строки.
  Не из окружения и не из аргументов: их видно в списке процессов и истории оболочки.
- `hashPassword` — из `password-auth.ts` с параметрами `passwordAuthenticationOptionsFromEnvironment()`;
  `generateIds` — три `generateUlid()` из `@krona/core`; `generateDomain` —
  `generateTenantDomain(crypto.randomInt)`.
- Успех — одна строка JSON `{"level":"info","message":"tenant_bootstrapped","tenantId":…,"domain":…}`,
  код 0. Отказ плана — `{"level":"error","message":"bootstrap_rejected","field":…,"reason":…}`, код 1.
  **Пароль, хеш и почта не выводятся никогда.**
- В `apps/api/package.json` — скрипт `"db:bootstrap": "node dist/db/bootstrap-cli.js"`.

## Чего не делать

- `buildBootstrapPlan` и его проверки не менять.
- HTTP-маршрут регистрации не делать — это отдельное решение (капча, письма, тарифы).
- Роль `krona_app` для вставок не использовать и суперпользователя не требовать.

Ревьюер выполнит команду на свежей базе домашнего сервера и войдёт созданным администратором.

## Тестировщику

Проверки по тексту задачи, не подглядывая в реализацию. Поддельный клиент запоминает запросы.
Закрепить:

- **главное**: первым запросом после `BEGIN` идёт `set_config('app.tenant_id', …, true)`
  с `tenantId` той же попытки, затем пять вставок в порядке плана, затем `COMMIT`;
- отказ плана (пароль не по политике) — результат с отказом, `connect` **не вызывался**;
- `23505` по `tenant_domains_pkey` на первой попытке — вторая попытка с другим адресом
  **и** другими идентификаторами, первая откатана, результат — данные второй;
- пять таких отказов подряд — `{ field: 'domain', reason: 'exhausted' }`, ровно пять попыток;
- `23505` по другому ограничению и любая иная ошибка — исключение, `ROLLBACK`, без повтора;
- `hashPassword` вызван ровно один раз при нескольких попытках;
- `release` вызывается после каждой попытки, в том числе неудачной;
- в выводе команды нет пароля, хеша и почты (проверка по тексту строки результата).

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта
(`../../../apps/api/...`).
