# FND-CTR-12 — resolvePromoteRoute: кто исполнит перевод объекта

> Полоса `pair` (первая пара). Кодер — `packages/contracts/src/**`, тестер — `packages/contracts/tests/**`.
> Импорты только через `@krona/core`.

- **Новый файл:** `packages/contracts/src/resolve-promote.ts`
- **Тесты:** `packages/contracts/tests/resolve-promote.test.ts` (пишет тестер)

Замыкание цепочки перевода. `buildPromoteTargetIndex` строит указатель доступных переводов,
`validatePromoteRequest` проверяет входящий запрос. Между ними дыра: никто не отвечает,
**какой модуль должен исполнить** проверенный запрос.

## Зачем это нужно

Перевод создаёт объект в чужом блоке: из сообщения — сделку CRM, из заявки — заказ. Решение
«кому передать» сейчас принимал бы вызывающий, сопоставляя запрос с указателем на глазок.
Две ошибки, которые так рождаются, стоят по-разному.

**Взять не тот модуль.** Если несколько модулей объявили один и тот же `target`, а выбор
делается «первым попавшимся», объект уйдёт тому, кто раньше зарегистрировался. Для клиента
это значит, что сделка создалась не в том блоке, и найти её он не сможет.

**Исполнить перевод, которого источник не объявлял.** `validatePromoteRequest` уже проверяет,
что цель входит в `promoteTargets` **источника**, но проверяет по списку, который ему передали.
Здесь сверка идёт с построенным указателем — то есть с тем, что реально установлено. Манифест
может объявлять цель, чей блок не установлен; тогда перевод невозможен, и сказать об этом
надо до создания объекта, а не после.

## Сигнатура (кодер публикует первым коммитом)

```ts
import { type Result, ValidationError } from '@krona/core';
import { type PromoteRoute, type PromoteTargetIndex } from './promote-index.js';

export function resolvePromoteRoute(
  sourceModuleId: unknown,
  target: unknown,
  index: PromoteTargetIndex,
): Result<PromoteRoute, ValidationError>;
```

Возвращается **существующий** тип `PromoteRoute` — своего не вводить.

## Требования (тестер проверяет их по этому тексту)

1. `sourceModuleId` не строка или не в формате reverse-DNS → `err({field:'sourceModuleId',
   reason:'invalid_id'})`. Регулярное выражение **переиспользовать**: в `promote-index.ts`
   оно уже объявлено, но без `export` — экспортируйте его там (одна строка, больше в файле
   ничего не менять) и импортируйте. Своей копии не заводить: в `apps/api` мы уже разгребали
   пять копий такого же выражения.
2. `target` не строка или не в формате `<block>.<Entity>` →
   `{field:'target', reason:'invalid_format'}`. Выражение для цели экспортировано из
   `validate-manifest.ts` — используйте его.
3. `index` не объект или без массива `routes` → `{field:'index', reason:'invalid_type'}`.
4. Маршрут ищется по **паре** `sourceModuleId` + `target`. Не найден →
   `{field:'target', reason:'route_not_found'}`.
5. **Неоднозначность — ошибка, а не повод выбрать первый.** Если в указателе нашлось больше
   одного маршрута с той же парой, → `{field:'target', reason:'ambiguous_route'}`.
   Молча взять первый значит отправить объект в блок, который выиграл гонку регистрации.
6. Если цель числится в `index.unavailable` для этого источника (строка вида
   `'<sourceModuleId> -> <target>'`), → `{field:'target', reason:'target_unavailable'}`.
   Это отличается от `route_not_found`: цель объявлена, но её блок не установлен, и
   администратору надо сказать именно это.
7. Проверку `unavailable` делать **до** поиска в `routes`: так причина будет точнее в случае,
   когда указатель по какой-то причине содержит и то, и другое.
8. Ошибка содержит только `{field, reason}` — **без идентификаторов и целей**. Они приходят
   из запроса недоверенного модуля.
9. Результат — тот же объект маршрута из указателя, замороженный. Вход не мутируется,
   `throw` нет — только `Result`. Чтение свойств — только собственные.
10. Функция чистая: ни времени, ни локали, ни состояния.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Без заглушек.

Тесты обязаны бить по веткам отказа: неверный `sourceModuleId`; неверный формат `target`;
`index` не той формы; маршрут не найден; **два маршрута с одной парой дают `ambiguous_route`,
а не первый из них** — это ключевой тест задачи; цель в `unavailable` даёт
`target_unavailable`, а не `route_not_found`; успешный поиск возвращает именно тот маршрут,
у которого совпали оба поля, а не только `target`; результат заморожен.

## Границы

`packages/contracts/src/resolve-promote.ts` плюс экспорт из `index.ts`; допускается добавить
`export` к существующему регулярному выражению в `promote-index.ts`, не меняя его поведения.
`validate-promote.ts`, `promote-index.ts` (кроме этой одной строки) и `validate-manifest.ts`
не менять. Ветка `pair/resolve-promote`.

## Отчёт кодера (agy-codex)

- **Ветка:** `pair/resolve-promote`
- **Что сделано:**
  1. Опубликована поверхность первым коммитом (`b40b9c0`):
     - Экспортировано регулярное выражение `MODULE_ID_RE` из `packages/contracts/src/promote-index.ts` без изменения логики;
     - Создан файл `packages/contracts/src/resolve-promote.ts` с сигнатурой `resolvePromoteRoute(sourceModuleId: unknown, target: unknown, index: PromoteTargetIndex): Result<PromoteRoute, ValidationError>` и временной заглушкой `throw new Error('не реализовано')`;
     - Добавлен экспорт `resolvePromoteRoute` в `packages/contracts/src/index.ts`;
     - Ветка `pair/resolve-promote` запушена в `origin` как сигнал тестировщику.
  2. Проведена оркестрация двумя моделями:
     - Черновик реализации на Flash (high): написана базовая логика валидации и поиска маршрута.
     - Доработка и верификация краевых случаев, инвариантов и чистоты на Gemini Pro (high): проверена валидация обратного DNS для идентификатора модуля через импортированный `MODULE_ID_RE`, формата `<block>.<Entity>` через импортированный `PROMOTE_TARGET_RE`, структурная валидация `index` и собственного массива `routes`, приоритетная проверка `unavailable` до прохода по `routes`, проверка собственных свойств (`hasOwn`) записей маршрута, строгий запрет выбора первого совпадения при дубликатах (`ambiguous_route`), заморозка возвращаемого объекта (`Object.freeze`), типизация и прохождение тайпчека (`tsc --build`).
  3. Полностью реализована функция `resolvePromoteRoute` в `packages/contracts/src/resolve-promote.ts`:
     - Валидация `sourceModuleId`: не строка или не соответствует `MODULE_ID_RE` → `err(new ValidationError({ field: 'sourceModuleId', reason: 'invalid_id' }))`.
     - Валидация `target`: не строка или не соответствует `PROMOTE_TARGET_RE` → `err(new ValidationError({ field: 'target', reason: 'invalid_format' }))`.
     - Валидация `index`: не объект, null, массив или отсутствие собственного свойства `routes`, являющегося массивом → `err(new ValidationError({ field: 'index', reason: 'invalid_type' }))`.
     - Проверка `unavailable`: до поиска в маршрутах проверяется наличие ключа вида `'<sourceModuleId> -> <target>'` в `index.unavailable`. При обнаружении → `err(new ValidationError({ field: 'target', reason: 'target_unavailable' }))`.
     - Поиск в `index.routes`: проверка по паре `sourceModuleId` и `target` с проверкой собственных свойств объекта (`hasOwn`).
     - Обработка неоднозначности: при нахождении более одного маршрута с совпадающей парой возвращается ошибка `err(new ValidationError({ field: 'target', reason: 'ambiguous_route' }))`.
     - Маршрут не найден: при отсутствии совпадений возвращается `err(new ValidationError({ field: 'target', reason: 'route_not_found' }))`.
     - Ошибки `ValidationError` содержат только `{ field, reason }`, без пользовательских идентификаторов и целей.
     - Успешный результат возвращает тот же объект маршрута из указателя, замороженный через `Object.freeze`.
     - Функция чистая: без времени, локалей хоста и внешнего состояния.
     - Все throw-заглушки устранены, рабочий код полностью написан.
     - Дисциплина ролей (PAIRED-TESTING): файлы тестов (`tests/**`) не создавались, не модифицировались и не просматривались.
  4. Пройден локальный гейт:
     - `npm run lint` — **ОК** (0 ошибок, 0 предупреждений);
     - `npm run typecheck` (`tsc --build`) — **ОК** (0 ошибок);
     - `npm test` — **ОК** (149 test files passed, 1 skipped, 4641 passed, 0 failed);
     - `npm run build` (`turbo run build`) — **ОК** (все 15 пакетов собраны успешно).
- **Что спорно:** Спорных моментов нет. Все требования спецификации FND-CTR-12 выполнены в точности.
