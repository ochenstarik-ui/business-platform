# FND-CORE-33 — смена адреса организации: что можно, а что нельзя

> Полоса `pair` (это pair-1; каталог `agents/pair/`, без цифры).
> Пакет `packages/core`. Ветка: `pair/tenant-domain-change`.
> Кодер — только `packages/core/src/**`, тестировщик — только `packages/core/tests/**`.

## Зачем

Владелец решил 2026-09-15, как устроен адрес организации:

- при регистрации он **выдаётся автоматически** и сам по себе не меняется;
- своё имя можно взять **только на тарифе «Макс»** — как в ВК: регистрируешься под
  `ид6446755`, а потом делаешь `суши-и-гедза`;
- **старый адрес остаётся закреплённым за организацией** и никому больше не достаётся.

Части готовы: проверка адреса (FND-CORE-22), перевод названия в адрес (FND-CORE-24),
случайная выдача при регистрации (FND-CORE-25). В базе есть `tenant_domains` с видами
`primary` и `custom` (FND-API-42).

Не хватает правила **самой смены**: какой адрес после неё главный, что делать со старым,
и что считать недопустимой сменой. Если это решит маршрут или экран, правило разъедется:
кто-то отдаст старый адрес другой организации, кто-то разрешит смену на бесплатном тарифе.

Проверено поиском: `renameTenantDomain`, `changeDomain`, `previous_domain` в `packages`
и `apps` не встречаются.

## Что сделать

Новый файл `packages/core/src/tenant-domain-change.ts`, экспорт из `packages/core/src/index.ts`.

```
export type TenantDomainKind = 'primary' | 'custom';

export type TenantDomainRecord = Readonly<{
  domain: string;
  kind: TenantDomainKind;
}>;

export type TenantPlan = 'free' | 'max';

export type TenantDomainChange = Readonly<{
  /** Новый главный адрес организации. */
  primary: string;
  /** Адреса, которые остаются закреплёнными и продолжают вести в организацию. */
  retained: readonly string[];
}>;

export function planTenantDomainChange(input: {
  readonly current: readonly TenantDomainRecord[];
  readonly requested: unknown;
  readonly plan: unknown;
}): Result<TenantDomainChange, ValidationError>;
```

### Правила — порядок важен

Отказы — `{ field, reason }`:

1. `current` не массив, пуст или в нём нет ровно одной записи с `kind: 'primary'` —
   `{ field: 'current', reason: 'invalid_value' }`. Организация без главного адреса или
   с двумя главными — это порча данных, молча выбирать один нельзя.
2. `plan` не `'free'` и не `'max'` — `{ field: 'plan', reason: 'invalid_value' }`.
3. `plan === 'free'` — `{ field: 'plan', reason: 'not_allowed' }`. Своё имя только на тарифе «Макс».
   Проверка тарифа идёт **раньше** проверки самого адреса: человеку на бесплатном тарифе
   незачем узнавать, свободно ли имя.
4. `requested` проходит `normalizeTenantDomain` (FND-CORE-22) — её отказ возвращается
   **как есть** (в том числе `reserved`, `too_short`, `invalid_character`).
5. Нормализованный `requested` уже есть среди `current` —
   `{ field: 'requested', reason: 'already_bound' }`.
   Просить адрес, который и так ведёт в эту организацию, бессмысленно.
6. Успех: `primary` — нормализованный `requested`; `retained` — **все** адреса из `current`
   в том же порядке, включая прежний главный. Ни один не теряется.

Результат заморожен, `retained` — замороженный массив. Входные данные не мутировать.

Функция **ничего не пишет и не проверяет занятость адреса другой организацией**: это делает
вызывающий в той же транзакции, где уникальный индекс базы скажет правду. Одной строкой в JSDoc.

## Чего не делать

- `tenant-domain.ts`, `tenant-domain-slug.ts`, `tenant-domain-generator.ts` не менять.
- Базу, миграции, тарифы и оплату не трогать.
- Возврат к старому адресу («перевесить главный обратно») — отдельное решение, не здесь.

## Тестировщику

Проверки по тексту задачи, не подглядывая в реализацию. Закрепить:

- **главное**: прежний главный адрес обязательно попадает в `retained` — смена не отбирает
  старый адрес у организации;
- порядок отказов: на бесплатном тарифе с заведомо плохим адресом (`'!!'`) приходит отказ
  по тарифу, а не по адресу;
- `plan: 'max'` и занятый этой же организацией адрес — `already_bound`;
- отказ по адресу приходит **из ядра**: `'кр'` даёт `too_short`, `'krona'` — `reserved`,
  и `reason` совпадает с тем, что вернула бы `normalizeTenantDomain`;
- `current` без главного адреса, с двумя главными, пустой массив, не массив —
  `{ field: 'current', reason: 'invalid_value' }`;
- успех: `primary` — нормализованный адрес (`'Sushi-I-Gedza'` → `'sushi-i-gedza'`),
  `retained` содержит все прежние адреса в исходном порядке;
- результат и `retained` заморожены, входной массив `current` не изменился.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта
(`../../../packages/core/...`).

---

## Отчёт кодера (agy-codex)

- **Ветка:** `pair/tenant-domain-change`
- **Что сделано:**
  1. Реализован модуль [packages/core/src/tenant-domain-change.ts](../../../packages/core/src/tenant-domain-change.ts):
     - Экспортированы типы: `TenantDomainKind` (`'primary' | 'custom'`), `TenantDomainRecord` (`Readonly<{ domain: string; kind: TenantDomainKind } >`), `TenantPlan` (`'free' | 'max'`), `TenantDomainChange` (`Readonly<{ primary: string; retained: readonly string[] } >`).
     - Реализована функция `planTenantDomainChange(input)` со строгой последовательностью проверок:
       1. Валидация `current`: не массив, пустой массив или количество записей с `kind: 'primary'` не равно 1 (включая невалидные элементы) возвращает `{ field: 'current', reason: 'invalid_value' }`.
       2. Валидация `plan`: значение не `'free'` и не `'max'` возвращает `{ field: 'plan', reason: 'invalid_value' }`.
       3. Ограничение тарифа: `plan === 'free'` возвращает `{ field: 'plan', reason: 'not_allowed' }` (выполняется до нормализации адреса).
       4. Нормализация `requested`: вызывается `normalizeTenantDomain` (FND-CORE-22), при ошибке возвращается `ValidationError` ядра как есть.
       5. Проверка привязки: если нормализованный адрес уже присутствует среди `current` (сравнение с учётом нормализации регистра/пробелов), возвращается `{ field: 'requested', reason: 'already_bound' }`.
       6. Успех: `primary` — нормализованный адрес `requested`, `retained` — массив всех адресов из `current` в исходном порядке (включая прежний главный). Массив `retained` и итоговый объект заморожены через `Object.freeze`. Входной массив `current` не мутируется.
     - JSDoc содержит обязательную строку: `Функция ничего не пишет и не проверяет занятость адреса другой организацией: это делает вызывающий в той же транзакции, где уникальный индекс базы скажет правду.`.
  2. Публичные экспорты добавлены в [packages/core/src/index.ts](../../../packages/core/src/index.ts).
  3. **Двухмодельная оркестрация:**
     - Черновик: Flash (high).
     - Доработка и аудит краевых случаев: Gemini Pro (high) — порядок отказов, иммутабельность (Object.freeze), регистронезависимое сопоставление с текущими доменами, сохранение порядка `retained`, строгие инварианты единственности `primary`, независимость от локали окружения.
  4. **Дисциплина ролей (PAIRED-TESTING):**
     - Работа велась исключительно в `packages/core/src/**`.
     - Файлы `tenant-domain.ts`, `tenant-domain-slug.ts`, `tenant-domain-generator.ts` не изменялись.
     - Файлы тестов (`tests/**`, `packages/core/tests/**`) не исследовались и не изменялись.
- **Гейт (локальный прогон):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов успешно собраны).
  - `npm test` — **ПРОЙДЕН** (7103 теста успешно, 0 падений).
  - `npm run test:boundaries` — **ПРОЙДЕН** (4/4 проверки пройдены).
  - Ветка `pair/tenant-domain-change` основана на актуальном `origin/main` + принятом FND-CORE-32.
- **Что спорно:**
  - Спорных моментов нет, все требования спецификации выполнены в точности.
