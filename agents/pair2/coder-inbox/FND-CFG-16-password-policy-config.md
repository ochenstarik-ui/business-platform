# FND-CFG-16 — требования к паролю из настроек

> Полоса `pair2`, пакет `packages/config` — свой для полосы.
> Ветка: `pair2/password-policy-config`.
> Кодер — только `packages/config/src/**`, тестировщик — только `packages/config/tests/**`.

## Зачем

Требования к паролю проверяет ядро: `checkPasswordPolicy` и `resolvePasswordPolicy`
с `DEFAULT_PASSWORD_POLICY` (FND-CORE-20/21). Пределы длины там можно передать,
но **передавать их некому**: ключей окружения под это нет, и все вызывающие
работают на значениях по умолчанию.

Это понадобится сразу в двух местах — при создании организации с первым администратором
(FND-API-45) и при восстановлении пароля. Когда владелец решит ужесточить требования,
менять придётся настройку, а не код в трёх местах.

Проверено поиском: `PASSWORD_MIN_LENGTH`, `PASSWORD_MAX_LENGTH`, `PASSWORD_POLICY`
в `packages`, `apps` и `.env.example` не встречаются.

## Что сделать

Новый файл `packages/config/src/password-policy-config.ts`, экспорт из
`packages/config/src/index.ts` тем же способом, что соседние файлы (`export * from …`).
Импорт из `@krona/core` — с построчным `/* eslint-disable boundaries/dependencies */`,
как в соседях.

```
export const PASSWORD_POLICY_ENV: Readonly<{
  minLength: 'PASSWORD_MIN_LENGTH';
  maxLength: 'PASSWORD_MAX_LENGTH';
}>;

export function readPasswordPolicyConfig(
  env: Readonly<Record<string, string | undefined>>,
): Result<PasswordPolicy, ValidationError>;
```

### Правила

Значение, пустое после обрезки пробелов, — **отсутствующее**. Отказы —
`{ field: <имя ключа окружения>, reason }`, первый найденный; поля проверяются
в порядке `minLength`, `maxLength`.

1. Разбор чисел строгий: только цифры, допустим ведущий `+`, пробелы по краям обрезаются.
   `'12.0'`, `'1e1'`, `'0x0c'`, `'12abc'`, отрицательные — `invalid_value`.
   `Number.parseInt` с хвостовым мусором не использовать.
2. `PASSWORD_MIN_LENGTH` — целое от `8` до `128`. Вне границ — `invalid_value`.
   Ключа нет — берётся `DEFAULT_PASSWORD_POLICY.minLength` из ядра, **не своё число**.
3. `PASSWORD_MAX_LENGTH` — целое от `16` до `1024`. Вне границ — `invalid_value`.
   Ключа нет — `DEFAULT_PASSWORD_POLICY.maxLength`.
4. Нижний предел больше верхнего — `{ field: 'PASSWORD_MAX_LENGTH', reason: 'invalid_value' }`.
   Это **строже**, чем ядро: `resolvePasswordPolicy` в таком случае молча берёт оба значения
   по умолчанию, и человек никогда не узнает, что его настройка не применилась.
   Здесь она должна быть отвергнута громко.
5. Итог — **результат `resolvePasswordPolicy`** из ядра с этими пределами, возвращённый как есть.
   Собирать объект политики самостоятельно нельзя: единственный источник правил — ядро.

`process.env` модуль не читает.

## Чего не делать

- `password-policy.ts` в ядре не менять.
- Требования к составу пароля (заглавные, цифры, словарь) сюда не добавлять — это ядро.
- `apps/api/.env.example` не трогать: ключи туда добавит задача, которая начнёт их читать.

## Тестировщику

Проверки по тексту задачи, не подглядывая в реализацию. Закрепить:

- пустое окружение — ровно `DEFAULT_PASSWORD_POLICY` из ядра (сравнение с самой величиной,
  а не с переписанными числами);
- границы: `8` и `128` проходят, `7` и `129` — `invalid_value`; `16` и `1024` проходят,
  `15` и `1025` — отказ;
- **главное**: `PASSWORD_MIN_LENGTH=100` вместе с `PASSWORD_MAX_LENGTH=50` — отказ по
  `PASSWORD_MAX_LENGTH`, а не молчаливый возврат значений по умолчанию;
- строгий разбор: `'12.0'`, `'1e1'`, `'0x0c'`, `'12abc'`, `'-12'` — отказ; `'+12'` проходит;
- пустая строка и пробелы — значение по умолчанию, не отказ;
- порядок отказов: неверны оба ключа — отказ по `PASSWORD_MIN_LENGTH`;
- модуль не читает `process.env`: подмена `process.env.PASSWORD_MIN_LENGTH` результат не меняет;
- успешный результат — то же самое, что вернул бы `resolvePasswordPolicy` с этими пределами.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта
(`../../../packages/config/...`).
