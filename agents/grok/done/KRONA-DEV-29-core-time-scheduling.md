# Отчёт: KRONA-DEV-29 — периоды, расписания и рабочее время (W-29)

- **Задание:** `../inbox/KRONA-DEV-29-core-time-scheduling.md`
- **Агент:** grok
- **Дата:** 2026-09-05
- **Ветка:** `grok/krona-dev-29-core-time-scheduling`
- **PR:** не открывался (по CRON-AUTONOMY); compare:
  https://git.ochenstarik.ru/ochenstarik/business-platform/compare/main...grok/krona-dev-29-core-time-scheduling
- **Commit:** `3085ccd97653c56421d35d067487064311141f48`

## Что сделано

Чистые функции в `packages/core/src/time-scheduling.ts`. Без внешних date-библиотек.
«Сейчас» всегда параметр; длительности — целые ms (без float).

1. **Интервал** `[start, end)` — tagged union `empty` | `degenerate` | `range`
   - `intersectIntervals`, `unionIntervals`, `differenceIntervals`, `containsInstant` / `containsInterval`
2. **Набор интервалов**
   - `normalizeIntervalSet` — merge overlapping + adjacent; degenerates dropped
   - `subtractIntervalSets` — результат упорядочен и без пересечений
3. **LocalDate / LocalTime** отдельно от Instant; конверсия через `zonedLocalToUtc` + `localDateOfInstant` (Intl / `zonedParts`)
4. **WorkCalendar** (timeZone, workWeekdays ISO 1–7, workStart/workEnd, holidays, transfers)
   - `workDurationMs`, `addWorkMs` / `addWorkHours`, `nextWorkingInstant`
   - transfers override weekday/holiday for that local date
5. **Recurrence** (структурой, без cron):
   - `every_n_days` | `every_nth_workday` | `nth_weekday_of_month` (n=1..5 или -1 last)
   - `nextOccurrences(rule, after, count)` — строго после `after`
6. Экспорт из `packages/core/src/index.ts`; тесты: `packages/core/tests/time-scheduling.test.ts` (22 cases)

### DST policy (LocalDate+LocalTime → UtcInstant)

- **Fall-back overlap** (wall time twice): prefer the **later absolute instant** (second occurrence).
- **Spring-forward gap** (wall time missing): **clamp forward** to the first valid local time after the gap.

### Behavior answers (required)

**1. addWorkHours if start is non-working**

`addWorkHours` / `addWorkMs` call `nextWorkingInstant` first: advance to the earliest instant ≥ start that lies inside a working span, **then** consume `workMs` along subsequent working spans (skipping nights/weekends/holidays). If `workMs === 0`, result is that next working instant.

**2. DST spring-forward / fall-back**

Calendar-day length in absolute ms changes (23h / 25h). Work spans are built from local `workStart`/`workEnd` via `zonedLocalToUtc`, so:
- If the transition is outside work hours (typical US 02:00), a normal 09–18 day still yields 9h absolute.
- If work hours span the spring gap, absolute work duration shrinks by the missing hour (tested: Sun 01:00–05:00 → 3h).
- On fall-back overlap, both endpoints use the later-instant policy, so the repeated hour is not double-counted (tested: Sun 01:00–05:00 → 4h).

## Verified

```text
lint typecheck test build green; 309 tests (22 new in time-scheduling)
```

## Not done

- Overnight work shifts (workEnd < workStart next day)
- Outside `packages/core` except report + assignments
- Forgejo PR (compare URL only)

## Questions

1. Keep isolated degenerates in IntervalSet, or drop forever (current: drop)?
2. Need overnight shift support in v2?
