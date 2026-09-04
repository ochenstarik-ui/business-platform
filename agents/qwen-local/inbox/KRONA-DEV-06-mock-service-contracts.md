# KRONA-DEV-06 — Mock service layer и типизированные контракты (Волна 1)

- **Кому:** qwen-local (через OpenCode)
- **Дата:** 2026-09-04
- **От кого:** владелец проекта
- **Ветка:** `qwen/krona-dev-06-mock-contracts`
- **Файл отчёта:** `../done/KRONA-DEV-06-mock-service-contracts.md`
- **Зависит от:** KRONA-DEV-01 (каркас) влит в `main`.
- **Ревью:** обязательно сильной моделью (claude) — задача security-нейтральная, но код проверяется.

## 0. Синхронизация (обязательно)

```bash
git fetch origin
git switch main && git pull --ff-only
git switch -c qwen/krona-dev-06-mock-contracts
```
Перед push: `git fetch origin && git rebase origin/main`.

## Что нужно сделать

Слой доступа к данным, отделённый от UI (KRONA-002 §21–22): `UI → Frontend Service Layer → API Interface → Mock Adapter`. Компоненты не должны знать, mock это или реальный backend.

1. В `packages/contracts`: типизированные интерфейсы сервисов-заглушек — `ProjectsService`, `CRMService`, `SettingsService`, `UpdateService` (методы list/get/create/update с типами DTO; пагинация/фильтры как типы).
2. Типы DTO и enum/status как **стабильные machine values** (`WON`, `NEW`, …) — без локализованного текста в данных.
3. **Mock-адаптер**, реализующий эти интерфейсы на статических данных + искусственная задержка; позже заменяется на HTTP-адаптер без изменения интерфейса.
4. Никакой бизнес-логики и записи в реальную БД — только типы и mock.

## Границы

- **Трогаешь только `packages/contracts/**`** (+ при необходимости mock-данные там же). Не лезь в токены (DEV-03), i18n (DEV-04), ui-kit (DEV-05), backend (`apps/api`).
- Деньги в DTO — `amount_minor: string|bigint` + `currency` (см. открытое решение PA-07: НЕ финализировать формат, просто не терять точность — если сомнение, писать `amount_minor: string`).
- Не менять корневой конфиг монорепо/CI.

## Как проверить результат

- `npm run build` и `npm test` зелёные; интерфейсы и mock-адаптер типизированы.
- Тест: вызов `CRMService.listContacts()` через mock-адаптер возвращает типизированные данные с задержкой.
- Интерфейс не зависит от того, mock это или HTTP (границу видно из типов).

## Контекст и ограничения

- `docs/krona/KRONA-002-FRONTEND-FOUNDATION.md` §21–22, §63–64; политика локальной модели — `../../LOCAL-MODEL-ROUTING.md`.
- Прогон через OpenCode оборачивать в `timeout`; формулировки узкие. Каждая правка — проверяемая.
- Ветка `qwen/...`, PR в `main`, **не мержить самому** — приёмка ревьюером (claude). Запись в `assignments.yaml` до старта.
- Не определено → «не определено» в отчёт.
