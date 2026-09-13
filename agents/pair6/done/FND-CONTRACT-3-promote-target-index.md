# FND-CONTRACT-3 — buildPromoteTargetIndex: куда можно перевести объект между блоками

> Полоса `pair6` (пакет `packages/contracts`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> **Первая задача полосы** — до сих пор она не получала заданий. Добро пожаловать в работу.
> Часть фундамента: `docs/109-PLATFORM-BLOCK-CONTRACT.md` (`PromoteTarget`, `BlockPromoteService`).
> `BlockContract.ts`, `load-order.ts`, `validate-manifest.ts` — НЕ менять, только импортировать типы.

- **Пакет:** `packages/contracts`
- **Новый файл:** `packages/contracts/src/promote-index.ts`
- **Тесты:** `packages/contracts/tests/promote-index.test.ts`
- **Экспорт:** дополнить `packages/contracts/src/index.ts`.

## Зачем это нужно
Смысл платформы в том, что объект одного блока можно «перевести» в объект другого: письмо из
коммуникации → в сделку, обращение → в задачу хелп-деска. Каждый блок объявляет в манифесте
`promoteTargets: PromoteTarget[]` (`{ target, label, command }`, где `target` в формате `<block>.<Entity>`).
Host должен один раз построить индекс «из какой сущности куда можно перевести» и уметь ответить UI,
какие кнопки перевода показать пользователю.

## КЛЮЧЕВОЕ ТРЕБОВАНИЕ
Перевод допустим, **только если целевой блок реально установлен и объявляет такую сущность**.
Иначе UI покажет кнопку в никуда, а host попытается вызвать команду несуществующего блока.
Цели, чей блок отсутствует в наборе, попадают в отдельный список `unavailable`, а не в основной индекс.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';
import { type BlockManifest, type PromoteTarget } from './BlockContract.js';

export interface PromoteRoute {
  readonly sourceModuleId: string;   // кто предлагает перевод
  readonly target: string;           // '<block>.<Entity>'
  readonly targetModuleId: string;   // чей это блок (по короткому имени из target)
  readonly label: string;
  readonly command: string;
}

export interface PromoteTargetIndex {
  /** доступные переводы, по возрастанию: sourceModuleId, затем target */
  readonly routes: readonly PromoteRoute[];
  /** объявленные цели, чей блок не установлен: '<sourceModuleId> -> <target>' */
  readonly unavailable: readonly string[];
}

export function buildPromoteTargetIndex(manifests: unknown): Result<PromoteTargetIndex, ValidationError>;
```

## Требования (тестер проверяет их)
1. `manifests` не массив → `err(field:'manifests', reason:'invalid_type')`. Пустой → `ok({ routes: [], unavailable: [] })`.
2. Элемент не объект, либо `id` не в формате reverse-DNS `ru.krona.<segment>` (строчные, ≥3 сегмента) →
   `err(field:'id', reason:'invalid_id')`. Дубликат `id` → `duplicate_module_id`.
   `promoteTargets` отсутствует или пуст — нормально (блок ничего не предлагает переводить).
3. Каждый `PromoteTarget`: `target`, `label`, `command` — непустые строки, иначе `err(field:'promoteTargets', reason:'invalid_target')`.
4. Формат `target` — **ровно два сегмента** `<block>.<Entity>`: первый строчный (`^[a-z0-9]+$`),
   второй с заглавной буквы (`^[A-Z][A-Za-z0-9]*$`). Не подходит → `invalid_target`.
5. `targetModuleId` определяется по первому сегменту: ищем среди набора манифест, у которого короткая часть
   `id` (последний сегмент reverse-DNS: `ru.krona.crm` → `crm`) совпадает с ним.
   - нашли → маршрут идёт в `routes`;
   - **не нашли → строка `'<sourceModuleId> -> <target>'` идёт в `unavailable`, и это НЕ ошибка.**
6. Целевой блок обязан объявлять эту сущность: второй сегмент `target` должен присутствовать в `entities`
   найденного манифеста. Если блок есть, а сущности у него нет → `err(field:'promoteTargets', reason:'unknown_target_entity')`.
   Это уже ошибка конфигурации, а не отсутствие блока.
7. Повтор одной и той же пары (`sourceModuleId`, `target`) → `err(reason:'duplicate_promote_target')`.
8. Блок может предлагать перевод **в себя** (например, задача → подзадача) — это допустимо, не ошибка.
9. Порядок: `routes` по `sourceModuleId`, затем по `target`; `unavailable` по возрастанию.
   Сравнение через `<`/`>`, **НЕ `localeCompare`** (не зависеть от локали хоста). Тест на воспроизводимость.
10. Результат заморожен (`Object.freeze`, включая вложенные массивы и объекты), вход не мутируется. Prototype-safe.
11. Возвращать **первую** ошибку. Без `throw` — только `Result`. Ошибка — только `{ field, reason }`,
    без reflected-ввода (не вставлять значение `target` в reason).
12. Денег здесь нет; `Number`/`parseFloat`/`toFixed` в файле быть не должно.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью (не заглушку).
Тесты обязательно: перевод в установленный блок → в `routes`; в отсутствующий → в `unavailable` без ошибки;
блок есть, а сущности нет → `unknown_target_entity`; кривой формат `target`; дубликат; перевод в себя; воспроизводимость порядка.

## Границы
Только `packages/contracts/src/promote-index.ts` (+ экспорт в `index.ts`) и тесты. Ветка `pair6/promote-index`.

## Отчёт кодера (agy6-codex)
- **Ветка:** `pair6/promote-index`
- **Что сделано:**
  1. Опубликованы интерфейсы `PromoteRoute`, `PromoteTargetIndex` и сигнатура функции `buildPromoteTargetIndex` в `packages/contracts/src/promote-index.ts`, а также экспорты в `packages/contracts/src/index.ts` первым коммитом как сигнал тестеру (`feat(contracts): add buildPromoteTargetIndex surface`).
  2. Реализована функция `buildPromoteTargetIndex(manifests)` в `packages/contracts/src/promote-index.ts`:
     - Проверка `manifests`: если не массив → `err({ field: 'manifests', reason: 'invalid_type' })`; если пустой → `ok({ routes: [], unavailable: [] })`.
     - Проход 1 (манифесты и ID): проверка объектов, формата reverse-DNS `ru.krona.<segment>` (≥3 сегментов, строчные буквы/цифры/точки) → `err({ field: 'id', reason: 'invalid_id' })`, дедупликация ID → `err({ field: 'id', reason: 'duplicate_module_id' })`. Индексация манифестов по короткому имени (последний сегмент).
     - Проход 2 (цели перевода):
       - Отсутствие или пустой `promoteTargets` допускается.
       - Если `promoteTargets` не массив, либо элемент не объект, либо поля `target`, `label`, `command` отсутствуют / не являются непустыми строками → `err({ field: 'promoteTargets', reason: 'invalid_target' })`.
       - Формат `target`: строго два сегмента `<block>.<Entity>`, первый `^[a-z0-9]+$`, второй `^[A-Z][A-Za-z0-9]*$` → `err({ field: 'promoteTargets', reason: 'invalid_target' })`.
       - Повтор пары `(sourceModuleId, target)` → `err({ field: 'promoteTargets', reason: 'duplicate_promote_target' })`.
       - Поиск целевого модуля по короткому имени:
         - Найден: проверяется наличие сущности в массиве `entities` целевого манифеста. Если сущность не объявлена → `err({ field: 'promoteTargets', reason: 'unknown_target_entity' })`. Если объявлена → маршрут добавляется в `routes` (`sourceModuleId`, `target`, `targetModuleId`, `label`, `command`).
         - Не найден: цель добавляется в `unavailable` в формате `'<sourceModuleId> -> <target>'` (не ошибка).
       - Перевод блока в самого себя разрешен и валидируется аналогично.
     - Сортировка: `routes` по `sourceModuleId`, затем по `target`; `unavailable` по возрастанию — через операторы `<` и `>` (без `localeCompare`, детерминированно и независимо от локали хоста).
     - Заморозка результата (`Object.freeze`) на всех уровнях (объект, массивы `routes` и `unavailable`, каждый объект маршрута).
     - Prototype-safety: безопасная проверка через `hasOwn` (`Object.prototype.hasOwnProperty.call`), Map для индексов.
     - Безошибочное возвращение `Result<PromoteTargetIndex, ValidationError>` без `throw`, без reflected input в reason.
     - Денежных вычислений нет; использование `Number`, `parseFloat`, `toFixed` отсутствует.
  3. Двухмодельная оркестрация: черновик Flash (high) + доработка и аудит краевых случаев Gemini Pro (high).
  4. Пройден полный локальный гейт: `npm run lint` (0 errors), `npm run typecheck` (0 errors), `npm test` (все 121 файл тестов, 3185 тестов зелёные, 0 фейлов), `npm run build` (все 15 пакетов собраны).
- **Спорные моменты:** отсутствуют, требования контракта соблюдены в точности.
