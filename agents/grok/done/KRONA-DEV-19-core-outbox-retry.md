# Отчёт: KRONA-DEV-19 — доставка событий и политика повторов (W-19)

- **Задание:** `../inbox/KRONA-DEV-19-core-outbox-retry.md` (удалён после выполнения)
- **Агент:** grok
- **Дата:** 2026-09-05
- **Ветка:** `grok/krona-dev-19-core-outbox-retry`
- **PR:** https://git.ochenstarik.ru/ochenstarik/business-platform/pulls/16

## Что сделано

Чистые типы и функции в `packages/core` (без БД / очередей / таймеров; `nowMs` и `random ∈ [0, 1]` передаются параметрами):

1. **Состояния записи доставки** — `packages/core/src/outbox.ts`
   - `pending` | `sending` | `delivered` | `delayed` | `poisoned`
   - разрешённые переходы: `pending→sending`; `sending→delivered|delayed|poisoned`; `delayed→sending|poisoned`; терминальные `delivered` / `poisoned`
   - `assertTransition` / операции возвращают `ConflictError` (`illegal_delivery_transition`) на недопустимый переход — тихого пропуска нет

2. **Политика повторов**
   - `RetryPolicy`: `baseDelayMs`, `maxDelayMs`, `maxAttempts`, `jitterFraction`
   - `computeRetryDelayMs(policy, attemptCount, random)`
   - `failDelivery`: transient → delayed или poisoned; permanent → сразу poisoned

3. **Классификация ошибок** — параметр `errorKind: 'transient' | 'permanent'` на входе в `failDelivery`

4. **Порядок в партиции**
   - `comparePartitionOrder`, `sortByPartitionOrder`
   - `canDeliverInPartitionOrder` / `assertPartitionDeliveryOrder`: меньший ULID не может быть доставлен после большего в той же группе

5. Экспорт из `packages/core/src/index.ts`
6. Тесты: `packages/core/tests/outbox.test.ts`

### Формула задержки

```
capped  = min(maxDelayMs, baseDelayMs * 2^(attemptCount - 1))
delayMs = capped * (1 - jitterFraction) + capped * jitterFraction * random
```

где `attemptCount ≥ 1` (число уже начатых попыток send), `random ∈ [0, 1]`.

### Границы разброса (jitter)

При фиксированном `capped`:

```
delayMs ∈ [capped * (1 - jitterFraction), capped]
```

При `jitterFraction = 0.2` и `capped = 4000`: `[3200, 4000]`. Значения `random` вне `[0, 1]` → `ValidationError`.

### После последней попытки

Если после `beginSending` запись имеет `attemptCount >= maxAttempts` и ошибка **transient**, `failDelivery` переводит в `poisoned` (без `nextAttemptAtMs`, без бесконечных повторов).  
Ошибка **permanent** отравляет сразу при первой такой классификации, независимо от оставшихся попыток.

`DEFAULT_RETRY_POLICY`: base 1000 ms, maxDelay 60_000 ms, maxAttempts 8, jitterFraction 0.2.

## Как проверено

```text
npx eslint .                         # exit 0
npx tsc --build                      # exit 0
npx vitest run                       # 144 passed (11 outbox)
npx turbo run build                  # 15 packages ok
```

Сценарии: рост задержки с потолком, границы jitter, исчерпание попыток → poisoned, permanent без retry, порядок ULID в партиции, отказ недопустимого перехода.

## Что не сделано

- Хранилище outbox, воркер, BullMQ, таймеры реального времени
- Изменения вне `packages/core/**` (кроме отчёта и `assignments.yaml`)

## Вопросы к приёмке

1. Устраивает ли equal-ish jitter `[capped*(1-j), capped]` вместо full-jitter `[0, capped]`?
2. Нужен ли явный API «отравить delayed» (переход `delayed→poisoned` уже разрешён в таблице, отдельной функции нет)?
