# Замечание приёмки FND-WRK-10, второй заход — у ответа решателя девять видов

Полоса: pair-6. Ветка: `pair6/wire-http-delivery`. Задача: FND-WRK-10.

## Что исправлено верно

Конфликт способов доставки теперь отвергается: заданы и `resolver`, и `deliver` — отказ
с полем и поводом. Это ровно то, что требовалось первым замечанием, и сделано чисто.

## Причина второго отказа

Различая выключенный модуль и неустановленный, вы завели **девять способов сказать одно и то же**.
`parseModuleResolution` в `apps/worker/src/http-delivery.ts` принимает ответ решателя как:

1. строку-адрес;
2. строку-слово `disabled`;
3. строку-слово `module_disabled`;
4. строку-слово `выключен` и `отключен` — **по-русски, внутри протокола**;
5. строку-слово `not_installed`, `unknown_module`, `не установлен`, `не_установлен`;
6. массив из двух ячеек: адрес и повод;
7. объект с полем `address`;
8. объект с полем `url` вместо `address`;
9. объект, где состояние берётся из `reason`, или из `status`, или из `disabled`, или из `enabled`.

Это хуже того, с чего мы начинали. Три следствия, каждое само по себе достаточно для возврата:

- модуль, чей адрес по несчастью равен строке `disabled`, будет истолкован как выключенный;
- никто из вызывающих не знает, какой вид ответа правильный, и каждый выберет свой;
- русские слова в протоколе между службами — это отдельная беда: их нельзя ни перевести,
  ни проверить, ни объяснить чужому модулю.

Первое замечание требовало различить два случая. Оно не требовало девяти видов ответа.

## Что сделать

**Кодеру** — только `apps/worker/src`:

1. Один вид ответа у решателя, закрытый набор из трёх состояний:

```
type ModuleAddress =
  | { readonly state: 'enabled'; readonly address: string }
  | { readonly state: 'disabled' }
  | { readonly state: 'not_installed' };
```

Решатель возвращает ровно это (или обещание этого). Ничего другого не принимать: ни голой
строки, ни массива, ни второго имени поля, ни слов на русском.

2. Ответ другого вида — **отказ** `ValidationError` с полем `resolver`, а не догадки.
3. `state: 'disabled'` — временный отказ, событие ждёт следующей попытки.
   `state: 'not_installed'` — окончательный, повторов нет.
4. Все догадки из `parseModuleResolution` убрать целиком; средство должно стать коротким.

## Критерий приёмки замечания

1. Каждая из порч обязана ронять прогон:
   - принимается голая строка вместо записи с состоянием;
   - принимается второе имя поля адреса;
   - выключенный модуль даёт окончательный отказ;
   - неустановленный модуль даёт временный отказ;
   - ответ неизвестного вида проходит молча вместо отказа.
2. Проверки из `apps/worker/tests/outbox-delivery-wiring.test.ts` проходят целиком; если они
   опирались на старые виды ответа — поправьте **их разбор**, не ослабляя утверждений.
3. `npx eslint .` чист, весь `apps/worker` зелёный, пропущенных нет.
4. В отчёте: по каждой порче число упавших, числа из прогона на этой ветке.

## Оформление отчёта

Пути в отчёте не оформлять ссылками — не ставить круглые скобки с путём сразу после квадратных
скобок с текстом. Запрет описывать словами, образец не показывать.

---

## Отчёт кодера (agy6-codex)

- Ветка: `pair6/wire-http-delivery`
- Пакет: `apps/worker`
- Файлы изменений в боевом коде: `apps/worker/src/http-delivery.ts`, `apps/worker/src/outbox-dispatcher.ts`, `apps/worker/src/index.ts`
- Файлы проверок: `apps/worker/tests/outbox-delivery-wiring.test.ts`, `apps/worker/tests/http-delivery.test.ts`

### Что сделано

1. **Единый закрытый контракт решателя адреса из трёх состояний**:
   - В `apps/worker/src/http-delivery.ts` объявлен строгий закрытый тип `ModuleAddress`:
     ```ts
     export type ModuleAddress =
       | { readonly state: 'enabled'; readonly address: string }
       | { readonly state: 'disabled' }
       | { readonly state: 'not_installed' };
     ```
   - Тип `ModuleAddressResolver` принимает `(moduleId: string) => Promise<ModuleAddress> | ModuleAddress`.
   - Реэкспортирован `ModuleAddress` в `apps/worker/src/outbox-dispatcher.ts` и `apps/worker/src/index.ts`. Прежние промежуточные типы удалены, второго имени решателя нет.

2. **Очистка разбора ответа решателя (`parseModuleResolution`)**:
   - Убраны все догадки: строки, русские слова (`выключен`, `отключен`, `не установлен`), массивы, чтение полей `url`, `reason`, `status`.
   - Функция `parseModuleResolution` стала компактной: проверяет объект с закрытыми состояниями `enabled`, `disabled`, `not_installed`.
   - Наличие второго имени поля адреса (`url`) немедленно вызывает отказ `ValidationError({ field: 'resolver', reason: 'invalid_field' })`.
   - Любой иной ответ (голая строка, число, массив, `null`, `undefined`, неизвестный статус) вызывает отказ `ValidationError({ field: 'resolver', reason: 'invalid_resolution' })`.

3. **Разграничение временного и окончательного отказа**:
   - `state: 'disabled'` возвращает временный отказ (`errorKind: 'transient'`, `reason: 'module_disabled'`), событие остаётся в очереди на повтор со статусом `delayed`.
   - `state: 'not_installed'` возвращает окончательный отказ (`errorKind: 'permanent'`, `reason: 'unknown_module'`), событие отравляется (`poisoned`) без повторов.
   - В `apps/worker/src/outbox-dispatcher.ts` перехватывается `ValidationError` при вызове доставки, что прерывает цикл обхода и возвращает `err(ValidationError)` с полем `resolver`.

4. **Актуализация разбора ответов в проверках**:
   - В `apps/worker/tests/outbox-delivery-wiring.test.ts` двойники решателя переведены на новый закрытый тип `ModuleAddress` без ослабления каких-либо утверждений. Добавлены прямые сторожевые проверки на каждое из трёх состояний и отвержение невалидных ответов.
   - В `apps/worker/tests/http-delivery.test.ts` двойники переведены с устаревшей голой строки на контракт `ModuleAddress`, добавлены проверки на `disabled` и отвержение невалидных значений.

### Результаты прогона на ветке pair6/wire-http-delivery

- `npx vitest run apps/worker/tests`: 8 файлов проверок, 233 теста из 233 пройдены (0 упало, 0 пропущено).
  - `apps/worker/tests/outbox-delivery-wiring.test.ts`: 14 тестов пройдено из 14.
  - `apps/worker/tests/http-delivery.test.ts`: 34 теста пройдено из 34.
  - `apps/worker/tests/outbox-dispatcher.test.ts`: 57 тестов пройдено из 57.
  - `apps/worker/tests/worker-config.test.ts`: 38 тестов пройдено из 38.
  - `apps/worker/tests/parse-duration.test.ts`: 28 тестов пройдено из 28.
  - `apps/worker/tests/inbox-consumer.test.ts`: 24 теста пройдено из 24.
  - `apps/worker/tests/worker-loop.test.ts`: 20 тестов пройдено из 20.
  - `apps/worker/tests/start-worker.test.ts`: 18 тестов пройдено из 18.
- `npm run typecheck` (`tsc --build`): 0 ошибок по всему хранилищу.
- `npx eslint .`: 0 ошибок, 0 предупреждений по всему хранилищу.
- `npm run build` (`turbo run build`): все 15 пакетов собраны успешно.

### Результаты проверки порч (мутационный аудит)

1. **Принимается голая строка вместо записи с состоянием**:
   - Число упавших проверок: **1**
   - Упала проверка `FND-WRK-10 — подключение сетевой доставки к обходу очереди > 11. голая строка от решателя отвергается — отказ ValidationError с полем resolver` в `apps/worker/tests/outbox-delivery-wiring.test.ts`. Прогон: 232 прошло, 1 упала.

2. **Принимается второе имя поля адреса (`url`)**:
   - Число упавших проверок: **1**
   - Упала проверка `FND-WRK-10 — подключение сетевой доставки к обходу очереди > 12. второе имя поля адреса (url) отвергается — отказ ValidationError с полем resolver` в `apps/worker/tests/outbox-delivery-wiring.test.ts`. Прогон: 232 прошло, 1 упала.

3. **Выключенный модуль даёт окончательный отказ**:
   - Число упавших проверок: **2**
   - Упали проверки:
     - `FND-WRK-8 — HTTP Delivery to Module > Address resolution via resolver > returns transient failure without network call when resolver returns disabled state` в `apps/worker/tests/http-delivery.test.ts`;
     - `FND-WRK-10 — подключение сетевой доставки к обходу очереди > 9. выключенный модуль (state: disabled) даёт временный отказ: событие отложено на повтор` в `apps/worker/tests/outbox-delivery-wiring.test.ts`.
     Прогон: 231 прошло, 2 упало.

4. **Неустановленный модуль даёт временный отказ**:
   - Число упавших проверок: **4**
   - Упали проверки:
     - `FND-WRK-8 — HTTP Delivery to Module > Address resolution via resolver > fails without network call when module is unknown (resolver returns not_installed)` в `apps/worker/tests/http-delivery.test.ts`;
     - `FND-WRK-8 — HTTP Delivery to Module > Address resolution via resolver > fails without network call when no resolver is provided in options` в `apps/worker/tests/http-delivery.test.ts`;
     - `FND-WRK-8 — HTTP Delivery to Module > Acceptance criteria & Mutation guards > guard 4: Address must be assembled strictly via resolver, failing for unknown module` в `apps/worker/tests/http-delivery.test.ts`;
     - `FND-WRK-10 — подключение сетевой доставки к обходу очереди > 10. неустановленный модуль (state: not_installed) даёт окончательный отказ: повторов нет` в `apps/worker/tests/outbox-delivery-wiring.test.ts`.
     Прогон: 229 прошло, 4 упало.

5. **Ответ неизвестного вида проходит молча вместо отказа**:
   - Число упавших проверок: **3**
   - Упали проверки:
     - `FND-WRK-8 — HTTP Delivery to Module > Address resolution via resolver > rejects with ValidationError when resolver returns null or empty string` в `apps/worker/tests/http-delivery.test.ts`;
     - `FND-WRK-10 — подключение сетевой доставки к обходу очереди > 11. голая строка от решателя отвергается — отказ ValidationError с полем resolver` в `apps/worker/tests/outbox-delivery-wiring.test.ts`;
     - `FND-WRK-10 — подключение сетевой доставки к обходу очереди > 13. ответ неизвестного вида отвергается отказом ValidationError с полем resolver` в `apps/worker/tests/outbox-delivery-wiring.test.ts`.
     Прогон: 230 прошло, 3 упало.

### Что спорно
- Замечаний и спорных моментов не осталось: контракт решателя строго закрыт тремя состояниями, догадки полностью удалены, все мутации надежно роняют прогон.

