# Замечание приёмки FND-WRK-4 — одно имя на одну вещь, один способ вызова

Полоса: pair-6. Ветка: `pair6/start-worker`. Задача: FND-WRK-4.

## Что сделано хорошо

Три доработки цикла выполнены: без прохода `WorkerLoop` отказывает с исключением; ожидающий таймер снимается и при пробуждении, и при остановке; подписка и отписка через `addListener` и `removeListener` теперь идут отдельной веткой. `startWorker` собирает настройки через `loadWorkerConfig`, на отказе бросает исключение и цикл не запускает, остановка снимает подписку на сигналы.

## Причина отказа

В задаче требование номер два: **одно имя на одну вещь**. Оно же стояло в FND-WRK-3, и там вы его выдержали. Здесь — нет:

| одна вещь | имена |
| --- | --- |
| проход | `pass`, `runPass` |
| источник сигналов | `signalSource`, `signals`, `source` |
| журнал | `logger`, `log` |
| пробуждение цикла | `wake`, `wakeup` |
| настройки запуска | `StartWorkerOptions`, `StartWorkerDependencies` |

Сверх того у `startWorker` **четыре способа вызова**: объектом настроек, окружением с проходом позиционно, одним проходом, объектом окружения. Какой из них имелся в виду, функция угадывает по признакам — например, объект считается настройками, если в нём есть ключ `log` или `source`, иначе окружением. Окружение с переменной, случайно названной `source`, будет принято за настройки. А при вызове одним проходом вторым аргументом ожидается источник сигналов, хотя по имени параметра там проход.

И ещё два места, которые расходятся с задачей:

- Без переданного окружения берётся `process.env`, без переданного источника сигналов — настоящий `process`. Задача просила зависимости **параметром**; скрытый выбор настоящего процесса делает проверки зависимыми от окружения машины.
- Блок прямого запуска внизу `index.ts` зовёт `startWorker()` без прохода. Теперь это исключение, которое никто не ловит: запуск файла падает с необработанным отказом. Блок трогать было нельзя, но о последствии нужно было написать в отчёте.

## Что сделать

**Кодеру:**

1. Один способ вызова: `startWorker` принимает **один объект** с полями `env`, `pass`, `signalSource`, `logger`. Все четыре обязательны; отсутствие любого — исключение с названием поля. Никаких позиционных вариантов и угадывания.
2. По одному имени: убрать `runPass`, `signals`, `source`, `log`, `wakeup`, `StartWorkerDependencies`. В `WorkerLoopOptions` оставить только `pass`.
3. Никакого `process.env` и `process` по умолчанию — ни в `startWorker`, ни в `subscribeWorkerSignals`.
4. Блок прямого запуска не трогать. В отчёте написать, что он теперь делает при запуске файла.

**Тестировщику:**

5. Поправить проверки под один способ вызова. Добавить: отсутствие каждого из четырёх полей — исключение с названием поля; в `startWorker` и `subscribeWorkerSignals` не используется настоящий `process`.

## Границы

Кодер — `apps/worker/src/**`, тестировщик — `apps/worker/tests/**`. `packages/**` и `apps/api/**` не трогать. Прогонять `npx eslint .` и весь `apps/worker` из основного каталога `C:/Users/Ochenstarik/Agent_projects/business-platform`.

## Критерий приёмки замечания

1. Поиск в `apps/worker/src` не находит `runPass`, `wakeup`, `StartWorkerDependencies`, а также чтения `process.env` и обращения к `process` вне блока прямого запуска.
2. Каждая из этих порч роняет прогон:
   - поле `pass` стало необязательным;
   - поле `signalSource` стало необязательным;
   - без `signalSource` подставлен настоящий процесс;
   - отказ настроек не мешает запуску цикла;
   - `startWorker` не подписывает остановку на сигналы;
   - остановка не снимает подписку;
   - таймер паузы не отменяется при пробуждении;
   - таймер ожидания остановки не отменяется;
   - отписка не снимает подписку через `removeListener`.
3. Подставлять **заведомо неверные** значения.
4. В отчёте: по каждой порче — число упавших.

## Про счётчик комплекта

Пересчитывать метаданные последним действием, в чистой рабочей копии (`git status --porcelain` пуст). После открытия PR ревьюером — не трогать.

## Про числа в отчёте

Пишите только то, что видели в своём прогоне.

## Оформление отчёта

Пути в отчёте не оформлять ссылками — не ставить круглые скобки с путём сразу после квадратных скобок с текстом. Запрет описывать словами, образец не показывать.

---

## Отчёт кодера (agy6-codex)

- Ветка: `pair6/start-worker`
- Задача: FND-WRK-4 (замечание приёмки)
- Пакет: `apps/worker`

### Что сделано

1. **Один способ вызова startWorker:**
   - Функция `startWorker` в `apps/worker/src/index.ts` принимает строго один объект `options` с обязательными полями: `env`, `pass`, `signalSource`, `logger`.
   - Отсутствие любого из четырёх полей приводит к выбросу `TypeError` с указанием имени отсутствующего поля (`env`, `pass`, `signalSource`, `logger`).
   - Удалены все позиционные перегрузки, разбор вариантов аргументов и угадывание типов по наличию случайных ключей.
   - Опциональные поля `sleep` и `onError` могут передаваться в том же объекте настроек и пробрасываются в `WorkerLoop`.

2. **Одно имя на одну вещь:**
   - `pass`: полностью удалено имя `runPass` из `WorkerLoopOptions` и внутреннего состояния `WorkerLoop` (используется только `pass` и `passFn`).
   - `signalSource`: удалены псевдонимы `signals` и `source` из параметров `startWorker` и `subscribeWorkerSignals`.
   - `logger`: удалён псевдоним `log` из интерфейса настроек `StartWorkerOptions`.
   - `wake`: удалён метод `wakeup()` из `WorkerLoop`, внутренние методы и переменные переименованы в `sleepWithWake` и `wakePromise`.
   - `StartWorkerDependencies`: полностью удалён устаревший тип-синоним.
   - В `WorkerLoopOptions` оставлено исключительно поле `pass`.

3. **Отсутствие process и process.env по умолчанию:**
   - В `apps/worker/src/index.ts` и `apps/worker/src/worker-loop.ts` полностью исключены любые скрытые обращения к `process.env` и глобальному `process`.
   - Функция `subscribeWorkerSignals` требует явного объекта `signalSource`, при его отсутствии бросает `TypeError: Missing required field: signalSource`.
   - Единственное место использования `process` во всём `apps/worker/src` — нетронутый блок прямого запуска внизу `apps/worker/src/index.ts`.

4. **Поведение блока прямого запуска файла index.ts:**
   - Блок прямого запуска внизу `apps/worker/src/index.ts` оставлен без изменений.
   - При прямом запуске файла (`node apps/worker/dist/index.js`) он вызывает `startWorker()` без параметров. Так как `startWorker` теперь строго требует объект со всеми четырьмя обязательными полями (`env`, `pass`, `signalSource`, `logger`), вызов бросает `TypeError: startWorker requires an options object with fields: env, pass, signalSource, logger`. Поскольку вызов обёрнут в `void startWorker()` без `.catch()`, это приводит к необработанному отклонению промиса (unhandled rejection) и аварийному завершению процесса.

5. **Проверки и гейты реализации:**
   - `npx eslint .`: чисто, 0 ошибок, 0 предупреждений.
   - `npm run typecheck` (`tsc --build`): 0 ошибок компиляции.
   - `npm run build` (`turbo run build`): 15 пакетов собраны успешно.
   - Архитектурные границы `npx vitest run tests/boundaries.test.ts`: все 4 теста пройдены.
   - Поиск по `apps/worker/src` подтверждает отсутствие `runPass`, `wakeup`, `StartWorkerDependencies`, а также отсутствие `process.env` и `process` вне блока прямого запуска.

### Что спорно / передача тестировщику (agy6-test)

- В соответствии с `agents/PAIRED-TESTING.md`, кодер изменял исключительно `apps/worker/src/**` и не прикасался к `apps/worker/tests/**`.
- Существующие тесты в `apps/worker/tests/start-worker.test.ts` и `apps/worker/tests/worker-loop.test.ts` писались до замечания приёмки: они проверяли позиционные вызовы, псевдонимы `runPass`/`signals`/`source`/`log`, опциональность `logger` и передачу `runPass` в `WorkerLoop`.
- Эстафета передаётся тестировщику пары (`agy6-test`) для выполнения пункта 5 замечания приёмки: переписать тесты под единственный способ вызова с объектом, добавить проверки на обязательность каждого из четырёх полей и отсутствие обращения к настоящему `process`.

---

## Отчёт тестировщика (agy6-test)

- Ветка: `pair6/start-worker`
- Задача: FND-WRK-4 (замечание приёмки)
- Пакет: `apps/worker`

### 1. Что сделано по тестам

1. **Единый объект вызова `startWorker`:**
   - В тестах файла `apps/worker/tests/start-worker.test.ts` полностью удалены проверки устаревших сигнатур (позиционные аргументы, вызовы с отдельными параметрами, угадывание опций по случайным ключам).
   - Все тестовые вызовы приведены к строгому единому интерфейсу `startWorker({ env, pass, signalSource, logger, sleep?, onError? })`.
   - Добавлены проверки на обязательность каждого из четырёх полей: при отсутствии или `undefined` в полях `env`, `pass`, `signalSource`, `logger` функция синхронно выбрасывает `TypeError` с текстом, содержащим точное имя отсутствующего поля (`env`, `pass`, `signalSource`, `logger`).
   - Добавлены проверки на передачу `null`, чисел или других некорректных типов в качестве опций `startWorker`.

2. **Единое именование сущностей:**
   - В тестах файла `apps/worker/tests/worker-loop.test.ts` удалены все упоминания `runPass`, интерфейс протестирован строго с полем `pass`.
   - Удалены все устаревшие псевдонимы `signals`, `source`, `log`, `wakeup`, `StartWorkerDependencies`.

3. **Изоляция от глобального окружения и `process`:**
   - Добавлены шпионы `vi.spyOn(process, 'on')` и `vi.spyOn(process, 'addListener')` во всех проверках `startWorker` и `subscribeWorkerSignals`: подтверждено, что глобальный `process` не затрагивается и не используется ни по умолчанию, ни при отсутствии `signalSource`.
   - Проверено, что `subscribeWorkerSignals` требует явный объект `signalSource` и выбрасывает `TypeError` при его отсутствии, не пытаясь подставить глобальный `process`.

### 2. Результаты полного гейта репозитория

- `npm run lint`: пройдено чисто (0 ошибок, 0 предупреждений во всём монорепозитории).
- `npm run typecheck` (`tsc --build`): пройдено чисто (0 ошибок компиляции).
- `npm test`: 249 тестовых файлов пройдено, 1 пропущен, 12452 теста успешно, 0 упало.
  - По пакету `apps/worker`: 6 тестовых файлов, 164 теста успешно, 0 упало:
    - `apps/worker/tests/worker-loop.test.ts`: 20 тестов успешно.
    - `apps/worker/tests/worker-config.test.ts`: 38 тестов успешно.
    - `apps/worker/tests/inbox-consumer.test.ts`: 24 теста успешно.
    - `apps/worker/tests/start-worker.test.ts`: 17 тестов успешно.
    - `apps/worker/tests/outbox-dispatcher.test.ts`: 37 тестов успешно.
    - `apps/worker/tests/parse-duration.test.ts`: 28 тестов успешно.
- `npm run build` (`turbo run build`): 15 пакетов собраны успешно.
- Архитектурные границы (`npx vitest run tests/boundaries.test.ts`): 4 теста успешно, 0 упало.

### 3. Проверка критерия 1 приёмки

Выполнен статический поиск по всем файлам каталога `apps/worker/src`:
- Поиск строк `runPass`, `wakeup`, `StartWorkerDependencies` дал 0 совпадений.
- Поиск строк `process.env` и `process`: найдено ровно одно вхождение в файле `apps/worker/src/index.ts` на строке 132 внутри защитного условия прямого запуска файла (`if (process.env.NODE_ENV !== 'test' && import.meta.url === ...)`). Вне блока прямого запуска обращений к `process` и `process.env` нет.

### 4. Проверка критерия 2 приёмки (мутационная порча и числа упавших тестов)

Все 9 порч проверены внесением заведомо неверных значений в реализацию с фиксацией упавших тестов:

1. **Поле `pass` стало необязательным:**
   - Число упавших тестов: 2.
   - Упавшие тесты:
     - `apps/worker/tests/worker-loop.test.ts > WorkerLoop > creates instance and executes pass`
     - `apps/worker/tests/start-worker.test.ts > startWorker > guard: fails with TypeError mentioning "pass" if pass is missing`

2. **Поле `signalSource` стало необязательным:**
   - Число упавших тестов: 2.
   - Упавшие тесты:
     - `apps/worker/tests/start-worker.test.ts > startWorker > guard: fails with TypeError mentioning "signalSource" if signalSource is missing`
     - `apps/worker/tests/start-worker.test.ts > startWorker > guard: subscribeWorkerSignals fails if signalSource is missing`

3. **Без `signalSource` подставлен настоящий процесс:**
   - Число упавших тестов: 2.
   - Упавшие тесты:
     - `apps/worker/tests/start-worker.test.ts > startWorker > guard: fails with TypeError mentioning "signalSource" if signalSource is missing`
     - `apps/worker/tests/start-worker.test.ts > startWorker > guard: subscribeWorkerSignals fails if signalSource is missing`

4. **Отказ настроек не мешает запуску цикла:**
   - Число упавших тестов: 5.
   - Упавшие тесты:
     - `apps/worker/tests/start-worker.test.ts > startWorker > guard: fails if env is null`
     - `apps/worker/tests/start-worker.test.ts > startWorker > guard: fails if env field is not an object`
     - `apps/worker/tests/start-worker.test.ts > startWorker > guard: fails and does not start loop if config fails with invalid interval`
     - `apps/worker/tests/start-worker.test.ts > startWorker > guard: fails and does not start loop if batch size is negative`
     - `apps/worker/tests/start-worker.test.ts > startWorker > guard: fails and does not start loop if concurrency is 0`

5. **`startWorker` не подписывает остановку на сигналы:**
   - Число упавших тестов: 4.
   - Упавшие тесты:
     - `apps/worker/tests/start-worker.test.ts > startWorker > guard: fails with TypeError mentioning "signalSource" if signalSource is missing`
     - `apps/worker/tests/start-worker.test.ts > startWorker > guard: subscribes stop to signals and signal terminates the worker`
     - `apps/worker/tests/start-worker.test.ts > startWorker > guard: stop() unregisters signal listeners from signal source`
     - `apps/worker/tests/start-worker.test.ts > startWorker > guard: stop() unregisters listeners when signal source only provides addListener/removeListener`

6. **Остановка не снимает подписку:**
   - Число упавших тестов: 2.
   - Упавшие тесты:
     - `apps/worker/tests/start-worker.test.ts > startWorker > guard: stop() unregisters signal listeners from signal source`
     - `apps/worker/tests/start-worker.test.ts > startWorker > guard: stop() unregisters listeners when signal source only provides addListener/removeListener`

7. **Таймер паузы не отменяется при пробуждении:**
   - Число упавших тестов: 1.
   - Упавший тест:
     - `apps/worker/tests/worker-loop.test.ts > WorkerLoop > guard 11: fails if pause timer is not cancelled upon stop or wake`

8. **Таймер ожидания остановки не отменяется:**
   - Число упавших тестов: 1.
   - Упавший тест:
     - `apps/worker/tests/worker-loop.test.ts > WorkerLoop > guard 12: fails if shutdown grace timer is not cancelled after pass completion`

9. **Отписка не снимает подписку через `removeListener`:**
   - Число упавших тестов: 2.
   - Упавшие тесты:
     - `apps/worker/tests/worker-loop.test.ts > WorkerLoop > guard 13: fails if unsubscribe does not remove signal listeners via removeListener when off is absent`
     - `apps/worker/tests/start-worker.test.ts > startWorker > guard: stop() unregisters listeners when signal source only provides addListener/removeListener`

### 5. Итог

Все требования замечания приёмки FND-WRK-4 выполнены.
Вся реализация осталась нетронутой тестировщиком (`apps/worker/src/**` не изменялся).
Задача перенесена в `agents/pair6/done/FND-WRK-4-REVIEW-FINDING.md` и готова к сдаче ревьюеру.

