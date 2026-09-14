# FND-CTR-9 — validatePromoteRequest: перевод объекта между блоками

> Полоса `pair` (первая пара). Кодер — `packages/contracts/src/**`, тестер — `packages/contracts/tests/**`.
> Импорты только через `@krona/core`.

- **Новый файл:** `packages/contracts/src/validate-promote.ts`
- **Тесты:** `packages/contracts/tests/validate-promote.test.ts` (пишет тестер)

Тип `PromoteRequest` объявлен в `BlockContract.ts` (строка 116) и используется в интерфейсе
`promote()`, но **проверки его на входе нет вовсе** — поиск по репозиторию не находит ни одной
валидации. Запрос приходит из модуля, то есть извне доверия.

## Зачем это нужно

Перевод создаёт объект в **чужом** блоке: из сообщения делается сделка CRM, из заявки — заказ.
Три вещи здесь опаснее остальных.

**Цель перевода.** `target` обязан входить в `promoteTargets` модуля-источника. Без этой
проверки модуль объявляет в манифесте одни цели, а в рантайме просит любые — и манифест
перестаёт что-либо значить как декларация намерений.

**Ключ идемпотентности.** По нему система решает, повтор это или новый перевод. Ключ без
ограничений длины и набора символов — это ключ, которым можно затопить хранилище дедупликации
или подобрать чужой. Пустая строка не должна считаться ключом: иначе все запросы без ключа
схлопнутся в один и второй перевод молча не выполнится.

**Предзаполнение.** `payload` уходит в чужой блок. Ключи `__proto__` и им подобные там не
нужны никогда, и отфильтровать их обязан тот, кто принимает запрос, а не тот, кто его исполняет.

## Сигнатура (кодер публикует первым коммитом)

```ts
import { type Result, ValidationError } from '@krona/core';
import { type PromoteRequest } from './BlockContract.js';

export function validatePromoteRequest(
  input: unknown,
  allowedTargets: readonly string[],
): Result<PromoteRequest, ValidationError>;
```

`allowedTargets` — это `promoteTargets` модуля-источника, уже проверенные
`validateBlockManifest`. Заново разбирать их формат здесь не нужно.

## Требования (тестер проверяет их по этому тексту)

1. `input` не объект или массив → `err({field:'request', reason:'invalid_type'})`.
   `allowedTargets` не массив → `{field:'allowedTargets', reason:'invalid_type'}`.
2. `sourceType` — обязательная непустая строка формата `<block>.<Entity>`: строчный блок,
   затем точка, затем имя с заглавной. Используйте **то же** регулярное выражение, что уже
   объявлено в `validate-manifest.ts` для целей перевода; если оно там не экспортировано —
   экспортируйте его оттуда, но не копируйте текст выражения. Две копии разойдутся.
   Несовпадение → `{field:'sourceType', reason:'invalid_format'}`.
3. `sourceId` — обязательная непустая строка без пробелов по краям, длиной не более 200
   символов. Иначе `{field:'sourceId', reason:'invalid_value'}`.
4. `target` — обязательная строка того же формата, что `sourceType`. Формат нарушен →
   `{field:'target', reason:'invalid_format'}`. Формат верный, но цели нет в `allowedTargets` →
   `{field:'target', reason:'target_not_allowed'}`. Это два разных отказа, и различать их нужно:
   первый — ошибка вызывающего, второй — нарушение декларации манифеста.
5. `target === sourceType` → `{field:'target', reason:'same_type'}`. Перевод объекта в себя же
   бессмысленен и обычно означает ошибку в вызывающем коде.
6. `idempotencyKey`, если задан: строка `^[A-Za-z0-9_-]{8,128}$`. Пустая строка, пробелы,
   слишком короткий или слишком длинный ключ → `{field:'idempotencyKey', reason:'invalid_value'}`.
   Отсутствие ключа — допустимо, это просто неидемпотентный запрос.
7. `payload`, если задан: объект, не массив. Ключи `__proto__`, `constructor`, `prototype`
   отвергаются с `{field:'payload', reason:'unsafe_key'}` — **не** молча отбрасываются:
   запрос, содержащий такой ключ, составлен неправильно, и вызывающий должен об этом узнать.
   Значения внутри `payload` не проверяются — их разберёт целевой блок.
8. Результат — нормализованный `PromoteRequest`: только известные поля, лишние отброшены,
   вход не мутирован, результат заморожен вглубь.
9. Ошибка содержит только `{field, reason}` — **без отражения значений**. Сюда попадают
   идентификаторы объектов и ключи идемпотентности, и им нечего делать в логах.
10. Чтение свойств — только собственные (`Object.prototype.hasOwnProperty`). Без `throw`,
    только `Result`. Ни `Date.now()`, ни зависимости от локали.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Без заглушек.

Тесты обязаны бить по веткам отказа: не объект; каждое обязательное поле отсутствует; неверный
формат `sourceType` и `target`; цель верного формата, но вне `allowedTargets`; `target` равен
`sourceType`; ключ идемпотентности пустой, из 7 символов, из 129 символов, с недопустимым
символом; `payload` с `__proto__`; `payload` массивом; лишние поля отброшены; результат заморожен.

## Границы

Только `packages/contracts/src/validate-promote.ts` плюс экспорт из `index.ts`; допускается
экспортировать существующее регулярное выражение из `validate-manifest.ts`, не меняя его
поведения. Ветка `pair/promote-request`.

## Отчёт кодера (agy-codex)

- **Ветка:** `pair/promote-request`
- **Что сделано:**
  1. Опубликована поверхность в первом коммите (`ae95237`): сигнатура `validatePromoteRequest` в `packages/contracts/src/validate-promote.ts`, экспорт в `index.ts`, экспорт `PROMOTE_TARGET_RE` из `packages/contracts/src/validate-manifest.ts`, ветка запушена в origin как сигнал тестировщику.
  2. Проведена оркестрация двумя моделями: черновик Flash (high) и доработка Gemini Pro (high) по инвариантам, безопасности prototype pollution, чистоте типов TypeScript и краевым случаям.
  3. Полностью реализована функция `validatePromoteRequest(input, allowedTargets)`:
     - Проверка входа `input`: отказ для non-object или array (`{field: 'request', reason: 'invalid_type'}`).
     - Проверка `allowedTargets`: отказ, если не массив (`{field: 'allowedTargets', reason: 'invalid_type'}`).
     - Проверка `sourceType`: обязательное строковое поле формата `<block>.<Entity>` с использованием экспортированного регулярного выражения `PROMOTE_TARGET_RE` из `validate-manifest.ts` (`{field: 'sourceType', reason: 'invalid_format'}`).
     - Проверка `sourceId`: обязательная непустая строка без пробелов по краям, длиной от 1 до 200 символов (`{field: 'sourceId', reason: 'invalid_value'}`).
     - Проверка `target`: обязательное поле формата `<block>.<Entity>` (`{field: 'target', reason: 'invalid_format'}`).
     - Защита от перевода объекта в себя: `target === sourceType` (`{field: 'target', reason: 'same_type'}`).
     - Проверка допустимости цели: проверка вхождения в `allowedTargets` (`{field: 'target', reason: 'target_not_allowed'}`).
     - Проверка `idempotencyKey` (если задан): валидация по регулярному выражению `/^[A-Za-z0-9_-]{8,128}$/` (`{field: 'idempotencyKey', reason: 'invalid_value'}`). Отсутствие или `undefined` допустимо.
     - Проверка `payload` (если задан): отклонение массивов и не-объектов (`{field: 'payload', reason: 'invalid_type'}`).
     - Защита от prototype pollution: обнаружение и отклонение опасных ключей `__proto__`, `constructor`, `prototype` и нестандартных прототипов в `payload` (`{field: 'payload', reason: 'unsafe_key'}`).
     - Глубокое клонирование и заморозка `payload` и всего результирующего `PromoteRequest` через `Object.freeze` и безопасный `Object.defineProperty`.
     - Отбрасывание лишних/неизвестных полей из входного объекта без мутации входа.
     - Ошибки валидации содержат только `{field, reason}` без отражения значений.
     - Чтение свойств исключительно через безопасный `hasOwn` (`Object.prototype.hasOwnProperty.call`).
     - Полное отсутствие `throw`, отсутствие зависимости от времени/таймзоны/локали хоста, отсутствие `number`/`parseFloat`/`toFixed` на денежном пути.
     - Файлы тестов не просматривались и не модифицировались.
  4. Пройден полный локальный гейт:
     - `npm run lint` — ОК (0 errors, 0 warnings).
     - `npm run typecheck` — ОК (0 errors).
     - `npm test` — ОК (136 test files passed, 3998 tests passed, 0 failed).
     - `npm run build` — ОК (все 15 пакетов собраны без ошибок).
- **Что спорно:** Спорных моментов нет. Спецификация FND-CTR-9 выполнена в точности.
