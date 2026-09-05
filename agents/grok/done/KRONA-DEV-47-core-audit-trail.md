# Отчёт: KRONA-DEV-47 — сведение журнала в читаемую историю (W-47)

- **Задание:** `../inbox/KRONA-DEV-47-core-audit-trail.md`
- **Агент:** grok
- **Дата:** 2026-09-05
- **Ветка:** `grok/krona-dev-47-core-audit-trail`
- **PR:** не открывался (по CRON-AUTONOMY); compare:
  https://git.ochenstarik.ru/ochenstarik/business-platform/compare/main...grok/krona-dev-47-core-audit-trail
- **Commit:** b6dc7d3

## Что сделано

Чистая механика в `packages/core/src/audit-trail.ts` над DomainEvent (W-18). Без БД/сети/доменных сущностей.

1. `buildFieldHistory` — история по полям (кто/когда/from/to).
2. `reconstructRecordAt` — снимок записи на момент времени.
3. `collapseWindowMs` — схлопывание серии правок одного поля одним актором.
4. Absent vs empty — см. ниже.
5. `sensitiveFields` — в истории kind:redacted, в снимке поле опущено.
6. Сортировка по occurredAt, затем id. Тесты: 8 cases.

### Как отличаются поля не было и поле очистили

- Не было: kind absent — ключ отсутствует в снимке.
- Очистили: kind value с null или пустой строкой — ключ есть.
- Legacy: нет ключа old/new_value или *_absent=true = absent; явный null = пусто.

### Что попадает в историю для чувствительного поля

Только факт изменения: from/to = kind redacted. Значения не сериализуются. В снимке поле отсутствует.

## Verified

lint / typecheck / test (574, +8) / build (15/15) — green

## Not done

- Forgejo PR (compare URL only)
- Outside packages/core except report + assignments

## Questions

Нет.
