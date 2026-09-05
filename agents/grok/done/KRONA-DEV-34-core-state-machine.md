# Отчёт: KRONA-DEV-34 — конечные автоматы и переходы состояний (W-34)

- **Задание:** `../inbox/KRONA-DEV-34-core-state-machine.md`
- **Агент:** grok
- **Дата:** 2026-09-05
- **Ветка:** `grok/krona-dev-34-core-state-machine`
- **PR:** не открывался (по CRON-AUTONOMY); compare:
  https://git.ochenstarik.ru/ochenstarik/business-platform/compare/main...grok/krona-dev-34-core-state-machine
- **Commit:** `41bc9bfcf38204bf702066a1efd5b844317acd24`

## Что сделано

Чистая механика в `packages/core/src/state-machine.ts`. Без доменных автоматов и внешних библиотек.

1. **Описание данными** — `StateMachineSpec` / `TransitionSpec`: states, initial, terminals, transitions (from/to/event + optional guard + effects).
2. **Разбор** — `defineStateMachine`: дубликаты, неизвестные/необъявленные состояния, выход из терминала в спеке, дубликат (from,event), недостижимые состояния, non-terminal без выхода → `ValidationError` один раз при разборе.
3. **Переход** — `fireTransition(machine, from, event, ctx)`:
   - нет ребра / выход из терминала → `ConflictError` (`illegal_transition` / `terminal_state`)
   - guard === false → `ConflictError` (`guard_rejected`)
   - успех → `{ from, to, event, effects }` (эффекты **не** исполняются)
4. **Эффекты** — `TransitionEffect { eventType, payload? }`; вызывающий строит DomainEvent (W-18) и пишет в outbox.
5. **Терминалы** — явно в `terminals`; исходящие рёбра в спеке запрещены; `fireTransition` из терминала всегда Conflict.
6. **Типы** — `EventsFromState<Spec, From>` сужает допустимые события при `as const` / `satisfies StateMachineSpec`; динамический вызов всё равно ловится `ConflictError`.
7. Экспорт из `packages/core/src/index.ts`; тесты: `packages/core/tests/state-machine.test.ts` (12 cases).

### Behavior answers (required)

**1. Как недопустимый переход отсекается**

- На уровне типов: `EventsFromState` + `satisfies` на спеке сужают `event` для известного `from`.
- На рантайме (обязательно): нет ребра → `ConflictError` reason `illegal_transition`; терминал → `terminal_state`; guard false → `guard_rejected`. Тихий успех невозможен.

**2. Что возвращается при неверном описании**

`defineStateMachine` → `Result.err(ValidationError)` с `details.reason`:
`unreachable_state`, `undeclared_target_state`, `non_terminal_without_exit`, `transition_from_terminal`, `duplicate_transition`, `unknown_state`, и т.п. Машина не создаётся.

## Verified

```text
eslint + tsc --build + turbo build + vitest run — green; 402 tests (12 new in state-machine)
```

## Not done

- Конкретные доменные автоматы (сделка/заказ) — вне границ
- Forgejo PR (compare URL only)
- Outside `packages/core` except report + assignments

## Questions

1. Нужен ли явный `onEnter` / `onExit` hook в спеке, или effects на ребре достаточно?
2. Разрешать ли несколько guards (AND) или один predicate достаточно?
