# KRONA-DEV-07 — Shared kernel в packages/core (Волна 1)

- **Кому:** grok
- **Дата:** 2026-09-05
- **От кого:** владелец проекта
- **Ветка:** `grok/krona-dev-07-core-kernel`
- **Файл отчёта:** `../done/KRONA-DEV-07-core-kernel.md`
- **Зависит от:** каркас KRONA-DEV-01 (уже в `main`).

## 0. Синхронизация (обязательно)

```bash
git fetch origin
git switch main && git pull --ff-only
git switch -c grok/krona-dev-07-core-kernel
```
Перед push: `git fetch origin && git rebase origin/main`.

## Что нужно сделать

Заложить доменно-нейтральное ядро в `packages/core` — типы и утилиты, на которые дальше опираются все модули. Только чистый TypeScript, без зависимостей на UI, БД и HTTP.

1. **Result/ошибки:** `Result<T, E>` (ok/err) и иерархия доменных ошибок с машинными кодами (`ValidationError`, `NotFoundError`, `ConflictError`, `ForbiddenError`), совместимая с каталогом ошибок (`docs/pilot1/PILOT-1-ERROR-CATALOG.md`). Коды — стабильные machine values, без локализованного текста.
2. **Идентификаторы:** helpers для **ULID** (генерация, валидация, тип-брендинг `Ulid`). Хранение — `VARCHAR(26)` (`architecture-decisions.yaml` → `identifiers.primary_key`).
3. **Деньги:** value object `Money` = `amount_minor` + `currency_code` (ISO-4217). Внутри — целочисленная арифметика (без float), сложение/вычитание/сравнение с проверкой валют. **Транспорт наружу — строкой** (`amount_minor: string`), чтобы не потерять точность в JS (открытое решение PA-07: формат не финализировать, но точность не терять).
4. **Дата/время:** тонкие helpers поверх стандартных API — работа с UTC-инстантами и явной таймзоной; **никакой ручной сборки строк дат** (форматирование — задача i18n-слоя).
5. **Типы прав:** доменно-нейтральные `Permission`, `Role`, `ActorContext` (tenant_id, user_id, permissions) — без реализации проверок (её делает backend).
6. **Unit-тесты (Vitest)** на всё перечисленное, включая граничные случаи денег (крупные суммы, разные валюты, отрицательные значения).

## Границы

- **Трогаешь только `packages/core/**`.** Не лезь в `packages/ui` (DEV-05), `packages/config/theme` (DEV-03), `packages/config/i18n` (DEV-04), `packages/contracts` (DEV-06), `apps/api` (DEV-02).
- Не менять корневой конфиг монорепо и CI.
- Никакой бизнес-логики доменов (CRM/Orders/Finance) — только ядро.
- Замеченное рядом — списком в отчёт, без самовольных правок.

## Как проверить результат

- `npm run build`, `npm run typecheck`, `npm test` — зелёные; `npm run lint` без нарушений `eslint-plugin-boundaries`.
- Тесты покрывают: Result ok/err, ULID валидацию, арифметику Money (в т.ч. отказ при разных валютах), отсутствие float в денежных операциях.
- `grep` подтверждает: нет `number` для денежных сумм и нет локализованных строк в ядре (привести в отчёте).

## Контекст и ограничения

- `docs/pilot1/PILOT-1-CODEBASE-LAYOUT.md`, `docs/07-DATABASE-ARCHITECTURE.md` §2.5 (деньги), `architecture-decisions.yaml` (ULID, money), `docs/pilot1/PILOT-1-ERROR-CATALOG.md`.
- Открытые решения не финализировать: PA-07 (транспорт денег) — просто не терять точность.
- Ветка `grok/...`, PR в `main`. **Не мержить самому** — приёмка ревьюером (claude). Запись в `agents/assignments.yaml` до начала работы.
- Не определено → «не определено» в отчёт, без выдумки.
