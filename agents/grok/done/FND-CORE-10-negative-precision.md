# FND-CORE-10 — негативные пути ядра проверяются «хоть как-нибудь»

> Исполнитель — `grok` (соло). Ветка `grok/negative-precision`.
> **Перед работой прочитай `agents/TASK-CHECKLIST.md`.**

- **Правятся:** `packages/core/tests/outbox.test.ts`, `delivery-batch.test.ts`,
  `partition.test.ts`, `events.test.ts`
- **`packages/core/src/**` не трогать вовсе.** Почему — ниже, это существенно.

## Зачем это нужно

Ты сам отметил это в отчёте по FND-CORE-9, и отметил верно. Списочных ожиданий в ядре нет,
зато много проверок, которые не проверяют почти ничего:

```ts
expect(isErr(r)).toBe(true);                          // partition.test.ts:93, 108, 131, 146 …
expect(() => eventType('Order confirmed')).toThrow(ValidationError);   // events.test.ts:46
```

Такая проверка зелёная при **любой** ошибке. Функция может отказать по совершенно другой
причине, указать не на то поле, перепутать две проверки местами — тест этого не заметит.
По моему подсчёту: `outbox` — 10 слабых против 4 точных, `events` — 6 против 2,
`partition` — 14 против 14, `delivery-batch` — 4 против 8.

Цена ровно та же, что у списочных ожиданий: тест создаёт видимость покрытия там,
где покрытия нет.

## Что сделать

Пройти четыре файла и в каждом негативном случае, где сейчас проверяется только факт отказа,
сверять **и поле, и причину** точно:

```ts
expect(field).toBe('partitionKey');
expect(reason).toBe('empty');
```

Для `toThrow` — то же самое: ловить ошибку и сверять её `field` и `reason`, а не только класс.
`toThrow(ValidationError)` в одиночку не принимается.

Где негативных случаев несколько подряд в цикле по входным значениям — у каждого значения
своя ожидаемая причина. Один общий `reason` на весь цикл означает, что ты не знаешь,
какая именно причина сработала на каждом входе.

## Главное правило этой задачи

**Ожидание пишется из задания и из смысла проверки, а не из того, что вернул код.**

Порядок работы: сначала напиши, какое поле и какая причина ДОЛЖНЫ быть, потом запусти.
Не наоборот. Соблазн подставить фактическое значение и получить зелёный здесь максимальный —
именно поэтому задача и ставится.

Если ожидание не совпало с фактом — это **находка, а не помеха**:

1. **Не правь `src/`.** Даже если очевидно, как починить. Даже если это твой собственный файл.
2. **Не подгоняй ожидание под факт.**
3. Оставь тест в том виде, в каком он падает… нет — так ветка будет красной и её нельзя принять.
   Поэтому: временно верни для этого одного случая прежнюю слабую проверку с комментарием
   `// FND-CORE-10: расхождение, см. отчёт` и **опиши случай в отчёте** по форме:
   файл и строка, вход, ожидал `field`/`reason`, получил `field`/`reason`, почему считаешь
   ожидание верным.

Я разберу каждое расхождение и заведу отдельную задачу на исправление кода. Молчаливая
правка `src/` под свой же тест лишает меня возможности это увидеть — а ровно такие
расхождения и есть цель задачи.

Если расхождений не нашлось — так и напиши. Это тоже результат, как и в прошлый раз.

## Границы

Только четыре перечисленных файла тестов. Не трогать:
- `packages/core/src/**` — ничего, никаких правок;
- `packages/core/tests/paging.test.ts` и `access-paging.test.ts` — их сейчас правит полоса `pair`;
- `agents/assignments.yaml`.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.

## Отчёт

В отчёте:
- сколько проверок ужесточено, по файлам;
- перечень расхождений по форме выше (или явное «расхождений нет»);
- отдельно: случаи, где ты не смог уверенно назвать ожидаемую причину — их тоже перечисли,
  это признак того, что поведение функции не описано однозначно.

Файл задачи перенеси в `agents/grok/done/`, из inbox убери сам.
PR не открывай — приму сам.

---

## Отчёт исполнителя (grok)

- **Ветка:** `grok/negative-precision`
- **Состояние:** `in_review`
- **PR:** не открывал (по протоколу)
- **Доска:** `agents/assignments.yaml` не трогал (FND inbox-only)
- **`packages/core/src/**`:** не трогал

### Сколько проверок ужесточено

| Файл | Ужесточено | Комментарий |
|------|------------|-------------|
| `packages/core/tests/outbox.test.ts` | **9** | слабые `isErr` / `toThrow` / reason-без-field |
| `packages/core/tests/events.test.ts` | **6** | `toThrow` без field/reason; `isErr` без деталей; reason-без-field |
| `packages/core/tests/delivery-batch.test.ts` | **0** | негативы валидации уже с точными `field`+`reason` |
| `packages/core/tests/partition.test.ts` | **0** | негативы уже через `detailsOf` → `{field, reason}` |
| **Итого** | **15** | |

#### outbox.test.ts (9)

1. `assertTransition('pending','delivered')` — добавлен `field: 'state'` (reason уже был).
2. Повторный `markDelivered` на `delivered` — `state` / `illegal_delivery_transition`.
3. `computeRetryDelayMs(..., random=-0.01)` — `random` / `out_of_range`.
4. `computeRetryDelayMs(..., random=1.01)` — `random` / `out_of_range`.
5. `beginSending` на `poisoned` — `state` / `illegal_delivery_transition`.
6. `beginSending` до `nextAttemptAtMs` — `nextAttemptAtMs` / `retry_not_due`.
7. `assertPartitionDeliveryOrder` — добавлен `field: 'eventId'` (reason уже был).
8. `partitionKey('')` — catch + `partitionKey` / `empty` (вместо голого `toThrow(ValidationError)`).
9. `createDeliveryRecord({ partitionKey: '   ' })` — `partitionKey` / `empty`.

#### events.test.ts (6)

1. `eventType('Order confirmed')` — `type` / `invalid_event_type`.
2. `eventType('OrderConfirmed')` — `type` / `invalid_event_type` (отдельное ожидание на каждый вход).
3. `createDomainEvent` с `requestId: '  '` — `requestId` / `empty`.
4. `createDomainEvent` с `schemaVersion: 0` — `schemaVersion` / `invalid_schema_version`.
5. `readDomainEvent` (event v3, reader v2) — добавлен `field: 'schemaVersion'`.
6. idempotency conflict (same key, different content) — добавлен `field: 'idempotencyKey'`.

Ожидания писались из смысла кейса / контракта валидации в комментариях и сигнатурах `packages/core/src` (READ ONLY), **до** прогона.

### Расхождения

**Расхождений нет.** Все 15 ужесточённых ожиданий совпали с фактом; слабые проверки с комментарием `// FND-CORE-10: расхождение, см. отчёт` не понадобились.

### Случаи без уверенной причины

**Нет.** Для каждого негатива поле и причина однозначно следовали из имени кейса / входа и документированного контракта ошибок (`ValidationError` / `ConflictError` details).

### Гейт (проверено)

- `npm run lint` — ок
- `npm run typecheck` — ок
- `npm test` — 5162 passed, 1 skipped (155 files passed | 1 skipped)
- `npm run build` — ок (turbo 15/15)
- Точечно четыре файла: outbox 18, delivery-batch 15, partition 39, events 8 — все зелёные
