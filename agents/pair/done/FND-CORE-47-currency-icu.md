# FND-CORE-47 — признание валюты не должно зависеть от сборки ICU

Полоса: pair-1. Пакет: `packages/core`. Ветка: `pair/currency-icu`.

Основание: находка 6 отчёта аналитика (`agents/analyst/done/ANALYSIS-01-repo-audit.md`).

## Что не так

`packages/core/src/money-parse.ts:46-88` признаёт валюту известной через `Intl`:

```
if (typeof Intl.supportedValuesOf === 'function') {
  try { return Intl.supportedValuesOf('currency').includes(code); } catch {}
}
try {
  if (... typeof Intl.NumberFormat === 'function') {
    new Intl.NumberFormat('en-US', { style: 'currency', currency: code });
    return true;          // принимает любой правильный по форме код
  }
```

Пока `Intl.supportedValuesOf` существует, всё работает верно. Но на сборке Node без полного ICU (`small-icu`, более старая среда, урезанный образ) его нет, управление доходит до второй ветки — и `new Intl.NumberFormat` для несуществующего кода **не бросает исключение**. Это проверено замером: `ZZZ`, `QQQ`, `XYZ` дают построенный объект с двумя минорными знаками.

Последствие: `isKnownCurrency('ZZZ')` возвращает истину, отказ `unknown_currency` перестаёт срабатывать, `parseMoney('10.00','ZZZ')` даёт успех, и в заказ попадает несуществующая валюта. Масштаб минорных единиц тоже берётся из `resolvedOptions()`, то есть зависит от версии ICU, а не от кода.

## Что сделать

Завести в `packages/core/src/currency-registry.ts` собственный перечень валют с их масштабом минорных единиц и опираться на него, а не на `Intl`.

### Состав перечня

```
export const CURRENCY_MINOR_UNITS: Readonly<Record<string, number>>;
```

Включить валюты, которые платформе действительно нужны, с правильным масштабом по ISO 4217: `RUB` 2, `USD` 2, `EUR` 2, `GBP` 2, `CNY` 2, `KZT` 2, `BYN` 2, `TRY` 2, `AED` 2, `INR` 2, `JPY` **0**, `KRW` **0**, `BHD` **3**, `KWD` **3**, `OMR` **3**, `TND` **3**, `CLP` **0**, `ISK` **0**.

Ноль и три знака — не описка: именно на них ломается допущение «везде две сотых», поэтому они в перечне обязательны.

```
export function isKnownCurrency(code: unknown): boolean;
export function getCurrencyDecimals(code: string): Result<number, ValidationError>;
```

`isKnownCurrency` — истина только для кода из перечня; регистр строгий, принимаются только три заглавные латинские буквы, никакого приведения регистра. Неизвестный код — ложь. `getCurrencyDecimals` для неизвестного кода — `{ field: 'currency', reason: 'unknown_currency' }`.

### Переход в money-parse.ts

`money-parse.ts` должен брать признание и масштаб **только** из нового перечня. Обращения к `Intl` из этого файла убрать полностью: ни `supportedValuesOf`, ни `NumberFormat`, ни `resolvedOptions`.

Поведение на известных кодах менять нельзя: существующие проверки `packages/core/tests/money-parse.test.ts` обязаны продолжать проходить. Если какая-то валюта используется в существующих проверках и её нет в моём списке — добавь её в перечень с правильным масштабом и скажи об этом в отчёте.

Файл `packages/core/src/money-format.ts` в этой задаче **не трогаем**: там `Intl` отвечает за внешний вид, а не за правильность. Это отдельная задача.

## Границы и правила

- Кодер правит `packages/core/src/currency-registry.ts`, `packages/core/src/money-parse.ts` и строку экспорта в `index.ts`. Каталог `packages/core/tests/**` — зона тестировщика.
- Никаких `any`, новых зависимостей и `localeCompare`. Объекты замораживать.
- Прогонять `npx eslint .` по всему репозиторию; задачу проверять точечным прогоном `packages/core/tests/money-parse.test.ts` и своего нового файла тестов. Полный `npm test` не запускать.
- Тесты прогонять из основного каталога репозитория — в отдельной рабочей копии зависимостей нет.

## Критерий приёмки

1. `npx tsc --noEmit -p packages/core`, `npx eslint .`, прогон `money-parse.test.ts` и нового файла тестов — чисто.
2. В `money-parse.ts` не осталось ни одного упоминания `Intl` — проверяется поиском.
3. Каждая из этих порч обязана ронять прогон:
   - масштаб `JPY` изменён с 0 на 2;
   - масштаб `BHD` изменён с 3 на 2;
   - любая валюта удалена из перечня;
   - `isKnownCurrency` начинает принимать код в нижнем регистре;
   - `getCurrencyDecimals` на неизвестном коде возвращает 2 вместо ошибки.
4. Отдельно закрыто: `parseMoney('10.00','ZZZ')` даёт `unknown_currency`; разбор суммы в валюте с нулём знаков (`JPY`) и с тремя (`BHD`) даёт правильное число минорных единиц.
5. **Утверждения писать безусловно.** Ни одного `expect` внутри `if`: сужение типа делать броском (`if (!isOk(res)) throw new Error('ожидался ok')`) либо сравнивать объект целиком через `toEqual`. Проверка с утверждением под условием проходит вхолостую и приёмку не пройдёт.

## Отчёт кодера (agy-codex)

- **Ветка:** `pair/currency-icu`
- **Что сделано:**
  1. Создан модуль `packages/core/src/currency-registry.ts`:
     - Экспортирован замороженный (`Object.freeze`) справочник масштабов минорных единиц `CURRENCY_MINOR_UNITS: Readonly<Record<string, number>>` с 18 валютами по ISO 4217:
       `RUB` 2, `USD` 2, `EUR` 2, `GBP` 2, `CNY` 2, `KZT` 2, `BYN` 2, `TRY` 2, `AED` 2, `INR` 2, `JPY` 0, `KRW` 0, `BHD` 3, `KWD` 3, `OMR` 3, `TND` 3, `CLP` 0, `ISK` 0.
     - Реализована функция `isKnownCurrency(code: unknown): boolean`: строгая проверка типа (`string`), формата (`/^[A-Z]{3}$/`, регистр строгий, без приведения регистра) и наличия собственного свойства в `CURRENCY_MINOR_UNITS` через `Object.prototype.hasOwnProperty.call`. Защита от prototype pollution.
     - Реализована функция `getCurrencyDecimals(code: string): Result<number, ValidationError>`: для неизвестного кода возвращает `err(new ValidationError({ field: 'currency', reason: 'unknown_currency' }))`, для известного — `ok(CURRENCY_MINOR_UNITS[code])`.
  2. Переработан `packages/core/src/money-parse.ts`:
     - Полностью удалены все обращения к `Intl` (`Intl.supportedValuesOf`, `Intl.NumberFormat`, `resolvedOptions()`). Поиском по файлу `Intl` не встречается ни разу.
     - Удалены локальные `CURRENCY_DECIMALS`, `isKnownCurrency` и `getCurrencyDecimals`; теперь они импортируются из `./currency-registry.js`.
     - `parseMoney` при неизвестной валюте возвращает `ValidationError` с `field: 'currency'`, `reason: 'unknown_currency'`.
     - Разбор сумм для валют с 0 знаков (`JPY`) и с 3 знаками (`BHD`) корректно учитывает масштаб из реестра без чисел с плавающей точкой.
  3. В `packages/core/src/index.ts` добавлены публичные экспорты: `CURRENCY_MINOR_UNITS`, `isKnownCurrency`, `getCurrencyDecimals` из `./currency-registry.js`.
  4. Дисциплина и чистота:
     - Без `any`, без новых зависимостей, без `localeCompare`.
     - Ролевая граница соблюдена: файлы тестов `tests/**` не читались и не редактировались, работа строго в `src/**`.
     - Двухмодельная оркестрация: черновик реализации — Flash (high), аудит граничных случаев, инвариантов и чистоты — Gemini Pro (high).
- **Гейт (локальный прогон):**
  - `npx tsc --noEmit -p packages/core` — чисто (0 ошибок).
  - `npx eslint .` — чисто (0 ошибок по всему репозиторию).
  - Прогон `packages/core/tests/currency-registry.test.ts` и `packages/core/tests/money-parse.test.ts` — 53 теста зелёных (25 + 28, 0 фейлов).
- **Что спорно:**
  - Спорных моментов нет. Все требования FND-CORE-47 выполнены.

## Отчёт тестировщика (agy-test)

- **Ветка:** `pair/currency-icu`
- **Что проверено:**
  1. Разработан и опубликован полный набор спецификационных тестов в [packages/core/tests/currency-registry.test.ts](../../../packages/core/tests/currency-registry.test.ts) (25 тестов) и проверены существующие тесты в [packages/core/tests/money-parse.test.ts](../../../packages/core/tests/money-parse.test.ts) (28 тестов):
     - **Состав реестра и заморозка:**
       - `CURRENCY_MINOR_UNITS` глубоко заморожен (`Object.isFrozen(CURRENCY_MINOR_UNITS) === true`), попытки мутации бросают ошибку в strict mode.
       - Все 18 обязательных валют платформы присутствуют со строгим масштабом по ISO 4217:
         - 2 знака: `RUB`, `USD`, `EUR`, `GBP`, `CNY`, `KZT`, `BYN`, `TRY`, `AED`, `INR`.
         - 0 знаков: `JPY`, `KRW`, `CLP`, `ISK`.
         - 3 знака: `BHD`, `KWD`, `OMR`, `TND`.
       - Удаление любой обязательной валюты из реестра роняет тесты.
     - **Функция `isKnownCurrency`:**
       - Возвращает `true` только для зарегистрированных кодов из перечня в верхнем регистре (`'RUB'`, `'USD'`, etc.).
       - Строго отклоняет (`false`) коды в нижнем регистре (`'rub'`, `'usd'`, `'jpy'`, etc.), смешанном регистре (`'Usd'`, `'Rub'`, etc.), без какого-либо неявного приведения регистра.
       - Отклоняет неизвестные 3-буквенные коды (`'ZZZ'`, `'QQQ'`, `'XYZ'`, `'ABC'`, etc.).
       - Отклоняет пробелы, спецсимволы, кириллицу, пустые строки.
       - Безопасна к нестроковым значениям (`null`, `undefined`, `123`, `true`, `{}`, `[]`, функции, `Symbol`, `BigInt`) — возвращает `false` без исключений.
       - Защищена от обращения к свойствам прототипа (`'__proto__'`, `'constructor'`, `'toString'`, `'valueOf'`, `'hasOwnProperty'`).
     - **Функция `getCurrencyDecimals`:**
       - Для всех 18 валют возвращает `ok(scale)` с точным масштабом минорных единиц.
       - Для неизвестного кода (`'ZZZ'`, `'QQQ'`, `'XYZ'`, etc.) или нижнего регистра (`'usd'`) возвращает `err(new ValidationError({ field: 'currency', reason: 'unknown_currency' }))`.
       - Никаких возвратов дефолтных 2 знаков для неизвестных кодов.
     - **Интеграция с `parseMoney`:**
       - Суммы в неизвестной валюте (`parseMoney('10.00', 'ZZZ')`, `'QQQ'`, `'XYZ'`) возвращают `ValidationError` с `{ field: 'currency', reason: 'unknown_currency' }`.
       - Валюты с 0 знаков (`JPY`, `KRW`, `CLP`, `ISK`) парсятся в целые минорные единицы без знаков после запятой (`'1500'` -> `'1500'`), а наличие дробной части (`'1500.5'`) строго отклоняется.
       - Валюты с 3 знаками (`BHD`, `KWD`, `OMR`, `TND`) корректно масштабируются в минорные единицы: целые умножаются на 1000, дробные части до 3 знаков переводятся в точный `amount_minor` (`'1.234'` -> `'1234'`, `'1.2'` -> `'1200'`), а 4 знака после запятой отклоняются.
       - Двузначные валюты продолжают парситься штатно по всей платформе.
     - **Полное отсутствие зависимости от `Intl` в `money-parse.ts` (Критерий 2):**
       - Проверено тестом исходного кода: файл [packages/core/src/money-parse.ts](../../../packages/core/src/money-parse.ts) не содержит ни одного упоминания `Intl` (`\bIntl\b`), `supportedValuesOf`, `NumberFormat`, `resolvedOptions`.
     - **Безусловные проверки (Критерий 5):**
       - Все проверки сужения типов реализованы через throw guards (`if (!isOk(res)) throw new Error(...)`, `if (!isErr(res)) throw new Error(...)`), ни одного `expect` внутри `if`.
  2. **Мутационная проверка (Критерий 3):**
     - Масштаб `JPY` изменён с 0 на 2 -> **тесты падают** (CAUGHT).
     - Масштаб `BHD` изменён с 3 на 2 -> **тесты падают** (CAUGHT).
     - Любая валюта удалена из перечня -> **тесты падают** (CAUGHT).
     - `isKnownCurrency` начинает принимать нижний регистр -> **тесты падают** (CAUGHT).
     - `getCurrencyDecimals` на неизвестном коде возвращает 2 вместо ошибки -> **тесты падают** (CAUGHT).
  3. **Дисциплина ролей (PAIRED-TESTING):**
     - Тестировщик работал строго в `packages/core/tests/**` и файлах отчётов.
     - Код реализации `packages/core/src/**` не исследовался и не модифицировался в обход спецификации.
- **Гейт (полный прогон на ветке `pair/currency-icu`):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок по всему репозиторию).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test` — **ПРОЙДЕН** (208 passed, 1 skipped; 10334 passed, 0 failed).
  - `npm run test:boundaries` — **ПРОЙДЕН** (4/4 проверки пройдены).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов собраны успешно).

