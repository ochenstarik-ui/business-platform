# FND-API-40 — план заведения первого арендатора и администратора

> Полоса `pair` (это pair-1; каталог `agents/pair/`, без цифры).
> Пакет `apps/api` — **чужой для полосы**, но pair-3 стоит до сброса лимита
> подписки, столкнуться не с кем. Ветка: `pair/bootstrap-plan`.
> Кодер — только `apps/api/src/**`, тестировщик — только `apps/api/tests/**`.

## Зачем

Кабинет поднят и работает: статика отдаётся, `/ready` показывает живые базу
и redis, `/contacts` без сессии честно отвечает 401. Войти в него нельзя —
в базе нет ни одного арендатора и ни одного пользователя, а завести их нечем.
Миграции создают только схему; ни команды, ни функции для первого
администратора в репозитории нет.

Это последнее, что отделяет кабинет от рабочего состояния.

## Что сделать в этой задаче

**Только чистую часть — план.** Выполнение плана в базе будет отдельной задачей:
её нельзя проверить на гейте, где нет Postgres, а смешивать проверяемое
с непроверяемым в одной ветке я не хочу.

Новый файл `apps/api/src/db/bootstrap-plan.ts`, экспорт из `apps/api/src/index.ts`.

```
export interface BootstrapAdminInput {
  readonly tenantName: string;
  readonly email: string;
  readonly password: string;
  readonly defaultLocale?: string;
}

export interface BootstrapIds {
  readonly tenantId: string;
  readonly userId: string;
  readonly roleId: string;
}

export interface BootstrapStatement {
  readonly sql: string;
  readonly params: readonly string[];
}

export interface BootstrapPlan {
  readonly statements: readonly BootstrapStatement[];
  readonly ids: BootstrapIds;
  readonly normalizedEmail: string;
}

export const BOOTSTRAP_ADMIN_PERMISSIONS: readonly string[];

export function buildBootstrapPlan(
  input: unknown,
  deps: { readonly passwordHash: string; readonly ids: BootstrapIds },
): Result<BootstrapPlan, ValidationError>;
```

### Правила

1. **Пароль в план не попадает.** Хеширование — забота вызывающего, сюда приходит
   готовый `passwordHash`. Сам `input.password` нужен только для проверки правил
   и не должен встречаться ни в одном `sql`, ни в одном `params`, ни в сообщении
   об отказе. Это главное требование задачи.
2. Пароль проверяется через `checkPasswordPolicy` из `@krona/core` — он появился
   в FND-CORE-20. Свою проверку не писать. `identityParts` — почта из `input`.
   Есть нарушения — отказ `{ field: 'password', reason: 'policy_violation' }`.
3. Почта нормализуется через `normalizeEmail` из `@krona/core`; в план идёт
   нормализованная и она же возвращается в `normalizedEmail`. Пустая или без `@` —
   отказ `{ field: 'email', reason: 'invalid_value' }`.
4. `tenantName` — непустая строка после обрезки, не длиннее 255 знаков, иначе
   отказ `{ field: 'tenantName', reason: 'invalid_value' }`.
5. `defaultLocale` по умолчанию `'ru-RU'`; если задан — непустая строка
   не длиннее 35 знаков, иначе `{ field: 'defaultLocale', reason: 'invalid_value' }`.
6. Каждый из трёх `ids` обязан быть ULID: 26 знаков из алфавита Кроуфорда
   (`^[0-9A-HJKMNP-TV-Z]{26}$` — ровно эта проверка стоит в миграции).
   Не ULID — отказ `{ field: 'ids', reason: 'invalid_value' }`. Сами идентификаторы
   здесь **не генерируются**: их даёт вызывающий, иначе функцию не проверить.
7. `passwordHash` — непустая строка, начинающаяся с `$scrypt$`
   (формат, который выдаёт `hashPassword` в `password-auth.ts`). Иначе отказ
   `{ field: 'passwordHash', reason: 'invalid_value' }`.
8. Состав плана — ровно четыре предложения, в этом порядке:
   `tenants`, `roles`, `users`, `user_roles`. Порядок определяется внешними
   ключами и должен быть закреплён проверкой.
9. Все значения передаются **параметрами** (`$1`, `$2`, …), ни одно не
   вклеивается в текст запроса. Порядок `params` совпадает с нумерацией.
10. Права администратора — именованная величина `BOOTSTRAP_ADMIN_PERMISSIONS`,
    одна на файл. По состоянию репозитория в `apps/api/src` требуются шесть:
    `contacts:read`, `contacts:write`, `context:read`, `orders:read`,
    `orders:write`, `session:revoke`. Если найдёшь в коде право, которого в этом
    перечне нет, — допиши и **скажи об этом в отчёте отдельной строкой**:
    перечень я собрал поиском и мог промахнуться.
11. Функция ничего не выполняет и никуда не ходит: ни базы, ни файлов, ни сети.

## Границы

`apps/api/src/db/bootstrap-plan.ts` и строка экспорта в `apps/api/src/index.ts`.
`password-auth.ts`, `migrate.ts`, `psql.ts` не трогать.
Схему не менять — план обязан лечь на существующие таблицы как есть.

## Тестировщику

Проверки в `apps/api/tests/`, по тексту задачи, не подглядывая в реализацию.
Обязательно закрепить:

- **пароля нет нигде** в возвращённом плане: ни в `sql`, ни в `params` —
  проверить обходом всех предложений, а не одним взглядом на первое;
- четыре предложения именно в порядке `tenants`, `roles`, `users`, `user_roles`;
- значения идут параметрами: в тексте запросов нет ни почты, ни имени арендатора,
  ни хеша;
- слабый пароль даёт `policy_violation`, и при этом пароль не попадает
  в сообщение об отказе;
- почта приводится к нормальному виду и в плане, и в `normalizedEmail`;
- не-ULID в любом из трёх идентификаторов отклоняется;
- хеш не того формата отклоняется;
- перечень прав — та самая именованная величина, а не переписанный рядом список.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта
(`../../../apps/api/...`).
