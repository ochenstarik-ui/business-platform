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

---

## Отчёт кодера (agy-codex)

- **Ветка:** `pair/bootstrap-plan`
- **Что сделано:**
  1. Создан модуль [apps/api/src/db/bootstrap-plan.ts](../../../apps/api/src/db/bootstrap-plan.ts) и экспортирован через [apps/api/src/index.ts](../../../apps/api/src/index.ts).
  2. Экспортированы типы `BootstrapAdminInput`, `BootstrapIds`, `BootstrapStatement`, `BootstrapPlan`, именованная константа `BOOTSTRAP_ADMIN_PERMISSIONS` и функция `buildBootstrapPlan`.
  3. Реализованы все правила задачи:
     - Пароль `input.password` ни при каких обстоятельствах не попадает в возвращаемый план (отсутствует во всех `sql`, `params` и полях `plan`) и не включается в сообщение об ошибке валидации при отклонении.
     - Проверка пароля выполняется через `checkPasswordPolicy` из `@krona/core` с передачей `identityParts` (исходная почта, нормализованная почта, локальная часть и подкомпоненты). Нарушения возвращают `{ field: 'password', reason: 'policy_violation' }`.
     - Почта нормализуется через `normalizeEmail` из `@krona/core`, нормализованное значение попадает в `users.email` и возвращается в свойстве `normalizedEmail`. Пустая строка или строка без `@` возвращает `{ field: 'email', reason: 'invalid_value' }`.
     - `tenantName` валидируется (непустая строка после обрезки, до 255 символов) и передается в параметрах в обрезанном виде. Ошибка — `{ field: 'tenantName', reason: 'invalid_value' }`.
     - `defaultLocale` по умолчанию `'ru-RU'`. Если задан — непустая строка до 35 символов, иначе `{ field: 'defaultLocale', reason: 'invalid_value' }`.
     - Все три идентификатора в `deps.ids` (`tenantId`, `userId`, `roleId`) валидируются регулярным выражением канонического ULID `^[0-9A-HJKMNP-TV-Z]{26}$`. При несоответствии — отказ `{ field: 'ids', reason: 'invalid_value' }`.
     - `deps.passwordHash` проверяется на непустую строку, начинающуюся с `$scrypt$`. Иначе отказ `{ field: 'passwordHash', reason: 'invalid_value' }`.
     - План содержит ровно 4 предложения в строгом порядке: `tenants`, `roles`, `users`, `user_roles`.
     - Все значения передаются через параметры `$1`, `$2`, ..., порядок `params` совпадает с нумерацией. В `roles` права администратора подставляются параметризованным массивом `ARRAY[$4, $5, ...]`.
     - Проверка прав `BOOTSTRAP_ADMIN_PERMISSIONS`: проверены все вызовы `permission(...)` и `requirePermission(...)` в `apps/api/src/**`. В кодовой базе используются ровно 6 прав (`contacts:read`, `contacts:write`, `context:read`, `orders:read`, `orders:write`, `session:revoke`). Никаких дополнительных или пропущенных прав в `apps/api/src` не обнаружено.
     - Функция является чистой: не производит обращений к базе данных, файловой системе или сети. Все возвращаемые объекты и массивы заморожены через `Object.freeze`.
  4. Оркестрация:
     - Черновик реализации подготовлен моделью Flash (high).
     - Доработка краевых случаев, типизации, чистоты и инвариантов выполнена с моделью Gemini Pro (high).
  5. Дисциплина ролей (PAIRED-TESTING):
     - Изменения кодера производились строго в `apps/api/src/**`. Файлы тестов не просматривались и не модифицировались.
- **Гейт (локальный прогон на ветке):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test` — **ПРОЙДЕН** (163 test files passed, 1 skipped; 5920 passed, 0 failed, 0 errors; независимые тесты тестера `bootstrap-plan.test.ts` — 50 из 50 passed).
  - `npm run build` — **ПРОЙДЕН** (15 пакетов собраны успешно, FULL TURBO).
  - Ветка `main` синхронизирована и влита в `pair/bootstrap-plan`.
- **Спорные вопросы:**
  - Отсутствуют. Заглушек нет, все 50 независимых тестов тестера зелёные, полный гейт пройден.

---

## Отчёт тестировщика (agy-test)

- **Ветка:** `pair/bootstrap-plan`
- **Что проверено:**
  1. Поверхность и типы в [apps/api/tests/bootstrap-plan.test.ts](../../../apps/api/tests/bootstrap-plan.test.ts):
     - Экспорт `buildBootstrapPlan` и `BOOTSTRAP_ADMIN_PERMISSIONS` из модуля `apps/api/src/db/bootstrap-plan.ts` и реэкспорт через `apps/api/src/index.ts`.
     - Наличие всех 6 обязательных прав в `BOOTSTRAP_ADMIN_PERMISSIONS`: `contacts:read`, `contacts:write`, `context:read`, `orders:read`, `orders:write`, `session:revoke`.
  2. Инварианты безопасности пароля (главное требование задачи):
     - Исходный пароль `input.password` ни при каких условиях не попадает в итоговый план: проверен полный обход всех предложений (`statements`), ни один SQL-текст и ни один элемент `params` не содержат пароль.
     - Пароль не включается в сообщения об ошибках валидации при отказе по политике.
     - Проверка политики паролей делегируется `checkPasswordPolicy` из `@krona/core` с передачей `identityParts` (включая имя пользователя и домен из email). Нарушения возвращают `{ field: 'password', reason: 'policy_violation' }`.
  3. Нормализация и валидация данных:
     - Почта нормализуется через `normalizeEmail` из `@krona/core` и возвращается в `normalizedEmail` и в параметрах предложения `users`. Пустая или некорректная почта без `@` отклоняется с `{ field: 'email', reason: 'invalid_value' }`.
     - `tenantName` валидируется (непустая строка после trim, длина до 255 символов) и передается в параметрах в обрезанном виде. Ошибки отклоняются с `{ field: 'tenantName', reason: 'invalid_value' }`.
     - `defaultLocale` корректно выставляется в `'ru-RU'` по умолчанию и принимает валидные локали (до 35 символов).
     - Все три идентификатора `tenantId`, `userId`, `roleId` строго валидируются на соответствие каноническому формату ULID (26 символов Кроуфорда `^[0-9A-HJKMNP-TV-Z]{26}$`).
     - `passwordHash` валидируется на непустую строку с префиксом `$scrypt$`.
  4. Структура плана и параметризация:
     - План содержит строго 4 предложения в требуемом внешними ключами порядке: `tenants`, `roles`, `users`, `user_roles`.
     - Все значения подставляются только параметрами (`$1`, `$2`, ...), тексты SQL не содержат конкатенаций пользовательских значений. Порядок параметров в массиве `params` строго соответствует их нумерации в SQL.
     - Возвращаемые структуры иммутабельны (`Object.freeze`).
  5. Дисциплина ролей (PAIRED-TESTING):
     - Изменения тестера вносились исключительно в `apps/api/tests/**`.
     - Файлы реализации в `apps/api/src/**` не модифицировались.
- **Гейт (полный прогон на ветке):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test` — **ПРОЙДЕН** (163 test files passed, 1 skipped; 5920 passed, 0 failed, 0 errors; все 50 тестов плана в `bootstrap-plan.test.ts` успешно пройдены).
  - `npm run build` — **ПРОЙДЕН** (15 пакетов успешно собраны, FULL TURBO).
- **Спорные вопросы:**
  - Отсутствуют. Заглушек нет, реализация полностью соответствует спецификации задачи, гейт полностью зелёный.

