# FND-CFG-14 — настройки ссылок восстановления пароля

> Полоса `pair2`, пакет `packages/config` — свой для полосы.
> Ветка: `pair2/password-reset-config`.
> Кодер — только `packages/config/src/**`, тестировщик — только `packages/config/tests/**`.

## Зачем

Восстановление пароля делается сразу, в первой версии входа (решение владельца 2026-09-15).
Одноразовый секрет для ссылки готов (FND-CORE-26), настройки почты — тоже (FND-CFG-13).
Не хватает трёх чисел, от которых зависит и безопасность, и то, не завалит ли платформа
человека письмами:

- **сколько живёт ссылка** — долгая ссылка из почтового ящика опаснее;
- **как скоро можно попросить новую** — иначе кнопкой «выслать ещё раз» можно завалить
  чужой ящик письмами;
- **сколько ссылок действует одновременно** — старые при выдаче новой гасятся, но предел нужен.

Числа должны лежать в конфигурации, а не в коде: подбирать их будем по опыту.

Проверено поиском: ключей `PASSWORD_RESET_*`, `*_LINK_TTL`, `RESET_TOKEN_TTL` в `packages`,
`apps` и `.env.example` нет. Сроки токенов сессии в `apps/api/src/session.ts` — это другое,
их не трогать.

## Что сделать

Новый файл `packages/config/src/password-reset-config.ts`, экспорт из
`packages/config/src/index.ts` тем же способом, что `smtp-config.ts` (`export * from …`).
Импорт из `@krona/core` — с построчным `/* eslint-disable boundaries/dependencies */`,
как в соседних файлах пакета.

```
export const PASSWORD_RESET_ENV: Readonly<{
  linkTtlMinutes: 'PASSWORD_RESET_LINK_TTL_MINUTES';
  resendCooldownSeconds: 'PASSWORD_RESET_RESEND_COOLDOWN_SECONDS';
  maxActiveLinks: 'PASSWORD_RESET_MAX_ACTIVE_LINKS';
}>;

export type PasswordResetConfig = Readonly<{
  linkTtlMs: number;
  resendCooldownMs: number;
  maxActiveLinks: number;
}>;

export function readPasswordResetConfig(
  env: Readonly<Record<string, string | undefined>>,
): Result<PasswordResetConfig, ValidationError>;
```

### Правила

Значение, пустое после обрезки пробелов, — **отсутствующее** (как в `readEnv` после FND-CFG-12):
берётся значение по умолчанию. Отказы — `{ field: <имя ключа окружения>, reason }`, **первый**
найденный, поля проверяются в порядке из `PASSWORD_RESET_ENV`.

1. `PASSWORD_RESET_LINK_TTL_MINUTES` — по умолчанию `60`. Целое число от `5` до `1440`
   включительно. Иначе — `invalid_value`. В результат — `linkTtlMs` в миллисекундах.
2. `PASSWORD_RESET_RESEND_COOLDOWN_SECONDS` — по умолчанию `60`. Целое от `30` до `3600`.
   В результат — `resendCooldownMs`.
3. `PASSWORD_RESET_MAX_ACTIVE_LINKS` — по умолчанию `3`. Целое от `1` до `10`.
4. Числа разбирать строго: только цифры, допустим ведущий `+`, пробелы по краям обрезаются.
   `'60.0'`, `'6e1'`, `'0x3c'`, `'60abc'`, `' 60 60'`, отрицательные — `invalid_value`.
   `Number.parseInt` с хвостовым мусором не использовать: он примет `'60abc'`.
5. Срок жизни ссылки **не меньше** времени до повторной отправки: если
   `resendCooldownMs > linkTtlMs` — `{ field: 'PASSWORD_RESET_RESEND_COOLDOWN_SECONDS',
   reason: 'invalid_value' }`. Иначе человек не может ни воспользоваться ссылкой, ни попросить новую.

Результат заморожен. `process.env` модуль не читает.

## Чего не делать

- Отправку писем, выдачу и проверку ссылок, базу — не делать.
- `session.ts` и сроки токенов сессии не трогать.
- `apps/api/.env.example` не трогать: ключи туда добавит задача восстановления пароля.

## Тестировщику

Проверки по тексту задачи, не подглядывая в реализацию. Закрепить:

- пустое окружение — значения по умолчанию: 3 600 000, 60 000, 3;
- границы: `5` и `1440` минут проходят, `4` и `1441` — `invalid_value`;
  `30` и `3600` секунд проходят, `29` и `3601` — отказ; `1` и `10` ссылок проходят, `0` и `11` — отказ;
- **главное**: `PASSWORD_RESET_LINK_TTL_MINUTES=5` вместе с
  `PASSWORD_RESET_RESEND_COOLDOWN_SECONDS=600` — отказ по полю времени повторной отправки,
  а не молчаливое принятие;
- строгий разбор: `'60.0'`, `'6e1'`, `'0x3c'`, `'60abc'`, `'-60'`, `'+60'` — первые пять отказ,
  `'+60'` проходит;
- пустая строка и строка из пробелов — значение по умолчанию, не отказ;
- порядок отказов: неверны сразу срок жизни и число ссылок — отказ по сроку жизни;
- модуль не читает `process.env`: подмена `process.env.PASSWORD_RESET_LINK_TTL_MINUTES`
  не меняет результат;
- результат заморожен.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта
(`../../../packages/config/...`).

## Отчёт кодера (agy2-codex)

- **Ветка:** `pair2/password-reset-config`
- **Что сделано в [`../../../packages/config/src/password-reset-config.ts`](../../../packages/config/src/password-reset-config.ts) и [`../../../packages/config/src/index.ts`](../../../packages/config/src/index.ts):**
  1. Экспортирована константа `PASSWORD_RESET_ENV` (`linkTtlMinutes: 'PASSWORD_RESET_LINK_TTL_MINUTES'`, `resendCooldownSeconds: 'PASSWORD_RESET_RESEND_COOLDOWN_SECONDS'`, `maxActiveLinks: 'PASSWORD_RESET_MAX_ACTIVE_LINKS'`), замороженная через `Object.freeze`.
  2. Экспортирован тип `PasswordResetConfig` (`Readonly<{ linkTtlMs: number; resendCooldownMs: number; maxActiveLinks: number; }>`).
  3. Реализована функция `readPasswordResetConfig(env)`:
     - Окружение читается исключительно из аргумента `env` (без обращений к `process.env`).
     - Пустые и состоящие только из пробелов строки, а также `undefined`/`null` считаются отсутствующими, для них берутся значения по умолчанию (`60` минут, `60` секунд, `3` ссылки).
     - Строгий разбор целых чисел через `/^\+?\d+$/` с триммингом пробелов по краям: запрещены числа с плавающей точкой (`'60.0'`), экспонентой (`'6e1'`), шестнадцатеричные (`'0x3c'`), отрицательные (`'-60'`), с внутренними пробелами (`' 60 60'`), с буквенно-мусорными суффиксами (`'60abc'`). Допустим ведущий знак `+` (`'+60'`).
     - Строгая проверка допустимых диапазонов целых чисел:
       - `PASSWORD_RESET_LINK_TTL_MINUTES`: 5..1440 включительно -> переводится в миллисекунды (`linkTtlMs = minutes * 60 * 1000`). Иначе — отказ `{ field: 'PASSWORD_RESET_LINK_TTL_MINUTES', reason: 'invalid_value' }`.
       - `PASSWORD_RESET_RESEND_COOLDOWN_SECONDS`: 30..3600 включительно -> переводится в миллисекунды (`resendCooldownMs = seconds * 1000`). Иначе — отказ `{ field: 'PASSWORD_RESET_RESEND_COOLDOWN_SECONDS', reason: 'invalid_value' }`.
       - `PASSWORD_RESET_MAX_ACTIVE_LINKS`: 1..10 включительно -> число ссылок (`maxActiveLinks`). Иначе — отказ `{ field: 'PASSWORD_RESET_MAX_ACTIVE_LINKS', reason: 'invalid_value' }`.
     - Проверка порядка полей: строго `PASSWORD_RESET_LINK_TTL_MINUTES` -> `PASSWORD_RESET_RESEND_COOLDOWN_SECONDS` -> `PASSWORD_RESET_MAX_ACTIVE_LINKS`, возвращается первый найденный отказ.
     - Инвариант срока жизни ссылки и времени повторной отправки: если `resendCooldownMs > linkTtlMs`, возвращается отказ `{ field: 'PASSWORD_RESET_RESEND_COOLDOWN_SECONDS', reason: 'invalid_value' }`.
     - Результат заморожен через `Object.freeze`.
  4. В [`../../../packages/config/src/index.ts`](../../../packages/config/src/index.ts) добавлен реэкспорт `export * from './password-reset-config.js'`.
  5. Соблюдены границы ролей (PAIRED-TESTING): файлы `tests/**` кодером не читались и не изменялись.
- **Гейт:**
  - `npm run lint`: ✅ 0 ошибок
  - `npm run typecheck`: ✅ 0 ошибок
  - `npm test`: ✅ 170 файлов тестов (6614 проверок) пройдены, 0 ошибок
  - `npm run build`: ✅ 15 пакетов собрано успешно
- **Что спорно:**
  - Спорных моментов нет, все требования и контракты постановки соблюдены в точности.

