# Отчёт: FND-API-28 — isolation-test повторяем на одной базе

- **Задание:** `../inbox/FND-API-28-isolation-test-repeatable.md` (перенесён в done)
- **Агент:** grok
- **Дата:** 2026-09-15
- **Ветка / коммиты:** `grok/isolation-repeatable` / `31e71541a541c53c31d6b75c7dd29a8b4460d8b0`
- **PR:** не открывался (по протоколу)

## Что сделано

Выбран **способ А (самоочистка)**: повторные прогоны полезнее, чем отказ при непустой базе — разработчик может гонять проверку изоляции подряд без пересоздания Postgres.

1. **`apps/api/src/db/isolation-test.ts`**
   - Перед блоком `INSERT … ON CONFLICT` добавлен scoped `DELETE` только по известным ID / `tenant_id IN (tenantA, tenantB)`: `audit_log` (включая мутации от `ContactsService.update` с прошлых прогонов), `order_state_transitions`, `order_lines` (в т.ч. cross-tenant id `9C`), `orders`, `contacts`, `companies`, `warehouses`, затем auth-дети (`consumed_refresh_tokens`, `sessions`, `user_roles`, `roles`) → `users` → `tenants`.
   - Константы `crossTenantOrderLineId` и `rolledBackAuditId` вынесены наверх файла.
   - `ON CONFLICT` для contacts расширен: полный сброс `first_name` / `last_name` / `email` / `phone` / `custom_fields` / `deleted_at`, чтобы второй прогон стартовал с тем же состоянием контакта, что и первый.
   - Утверждения изоляции не ослаблялись (точные счётчики и жёсткие tenant-проверки сохранены).

## Как проверено

```text
npm run lint       — green (eslint .)
npm run typecheck  — green (tsc --build)
npm test           — green (5505 passed | 1 skipped)
npm run build      — green (turbo, 15/15)
```

**Живой Postgres в этой среде недоступен** (`DATABASE_URL` / `MIGRATION_DATABASE_URL` не заданы). Двойной прогон isolation-test на одной базе здесь не выполнялся — нужна приёмка на стенде с БД. Логика правки разобрана по коду: очистка снимает лишние `audit_log` и сбрасывает поля контакта до seed.

## Что не сделано

- PR не открывался (по заданию).
- `assignments.yaml` не трогался (FND-* не на доске).
- Миграции и прочие файлы `apps/api/src/**` не менялись.
- Живой двойной прогон isolation-test — на приёмке.

## Замечено рядом

Нет. `orders-isolation.test.ts` по-прежнему skipped без БД — ожидаемо.

## Вопросы к приёмке

Нет. Просьба прогнать isolation-test дважды подряд на одной базе и подтвердить зелёный результат оба раза.
