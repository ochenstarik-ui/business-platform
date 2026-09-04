# KRONA-DEV-01 — Монорепо-каркас, App CI и Frontend Foundation (shell на mock)

- **Кому:** antigravity
- **Дата:** 2026-09-04
- **От кого:** владелец проекта
- **Ветка:** `antigravity/krona-dev-01-frontend-foundation`
- **Файл отчёта:** `../done/KRONA-DEV-01-monorepo-frontend-foundation.md`

## Что нужно сделать

Заложить монорепо-каркас (F-01) и первый **frontend foundation** «Кроны»: запускаемый `apps/admin`, который выглядит как продукт, но работает на mock. Это разблокирует всех остальных.

**1. Монорепо-каркас (F-01), в этом же репозитории (ADR-018):**
- Turborepo + npm workspaces; Node ≥20; TypeScript strict.
- ESLint flat config + `eslint-plugin-boundaries` (границы модулей), Prettier, Vitest.
- Структура: `apps/{api,worker,admin}` + `packages/{core,db,contracts,ui,config,modules}`. Backend-приложения (`api`, `worker`) — минимальные заглушки (их наполняет KRONA-DEV-02); ты отвечаешь за то, чтобы каркас собирался.
- **App CI** отдельным workflow-джобом рядом с существующим docs-CI (не ломать `Docs and API contract`): `lint`, `typecheck`, `test`, `build`. Turborepo-кэш, чтобы docs-only PR не гоняли кодовые джобы зря.

**2. Design tokens (источник — `docs/krona/KRONA-COLOR-SYSTEM.md`):**
- CSS-переменные в `packages/config` (или `packages/ui`) для **трёх тем**: **Soft Light (по умолчанию)**, Light, Dark. Все токены из спеки (`--krona-*`), семантические роли (bg/surface/text/border/green/gold/success/warning/danger/info/ai/chart/…).
- Переключатель темы (user preference + system + persisted). Никогда не использовать чистый `#FFFFFF`/`#000000` как большие поверхности; только через токены, не сырой HEX в компонентах.

**3. i18n (KRONA-002 §25–44):**
- Библиотека i18n, namespaces по доменам (`common`, `navigation`, `crm`, `settings`, `validation`, `errors`, …), языки `ru` (основной) и `en`.
- Определение локали: `user.locale → tenant.default_locale → browser → ru`. Персист. Переключатель языка без logout и без потери страницы.
- Locale-aware форматтеры дат/чисел/валют/процентов; pluralization через plural rules. **Запрещены hardcoded UI-строки** — только `t('key')`. По возможности — lint-правило/проверка против хардкода.

**4. Application Shell + динамическая навигация (KRONA-002 §7–12, KRONA-003 §4–5, §32–33, §50):**
- Sidebar (desktop + collapsed + mobile drawer), Header, Company Switcher, Project Switcher, Global Search/Command Palette (Ctrl/Cmd+K, заглушка), Notifications (заглушка), User Menu, Breadcrumbs, Language Switcher, Theme Switcher.
- **NavigationRenderer**: sidebar (модули) и top-nav (разделы) строятся из **конфигурации** (`getNavigationConfig()` из mock), фильтруются по enabled-модулям/разделам и permissions/entitlements (заглушки Gate-компонентов). Sidebar НЕ раскрывает подменю; клик по модулю → его Overview; разделы — в верхней навигации.
- Модель контекста: `TenantContext` и `ProjectContext` (KRONA-002 §48–49).
- Хотя бы один модуль (например CRM) с Overview + 2–3 раздела и пустой список — для демонстрации механики.

**5. Mock-архитектура (KRONA-002 §21):** `UI → Frontend Service Layer → API Interface → Mock Adapter`. Компоненты не знают, mock это или backend. Типизированные service-интерфейсы (`CRMService`, `ProjectsService`, …) — черновики контрактов.

## Границы

- **Не** реализовывать реальный backend, БД, auth — это KRONA-DEV-02.
- **Не** делать AI-модуль (KRONA-004) — отдельная поздняя фаза.
- **Не** трогать нормативные `docs/*.md`, ADR, `scripts/`, docs-CI джоб. Замеченные проблемы — списком в отчёт.
- **Не** переименовывать продукт: имя в UI-строках/бренде — предмет i18n и отдельного brand-решения; в коде/пакетах/доменах `krona-*` — кодовое имя, product_name остаётся `Business Platform`.
- Полный clickable-продукт всех модулей (Dashboard/Marketing/Analytics/Settings/Update-Center страницы) — **следующими** задачами, не здесь. Здесь — каркас + одна модульная вертикаль (CRM shell) как доказательство механики.

## Как проверить результат

- `npm ci && npm run build` и app-CI джоб — зелёные; docs-CI (`node scripts/check-docs.mjs`, `node scripts/tasks.mjs validate`) не сломан.
- `apps/admin` запускается локально; открывается Application Shell.
- Переключение темы (Soft Light/Light/Dark) и языка (ru/en) работает и персистится; строки идут через i18n (нет hardcoded русского текста в компонентах).
- Sidebar и top-nav строятся из mock-конфигурации; отключение модуля/раздела в конфиге убирает его из навигации.
- `grep` по компонентам не находит сырых HEX-цветов вместо токенов и hardcoded UI-строк (привести доказательство в отчёте).

## Контекст и ограничения

- Спеки: `docs/krona/KRONA-002-FRONTEND-FOUNDATION.md`, `docs/krona/KRONA-003-CONFIG-NAV-PROFILES.md`, `docs/krona/KRONA-COLOR-SYSTEM.md`; план — `docs/KRONA-000-DEVELOPMENT-KICKOFF.md`; сверка/приоритеты — `docs/krona/README.md`.
- Нормативные ориентиры: `docs/37-DESIGN-SYSTEM.md`, `docs/36-FRONTEND-ARCHITECTURE.md`, `docs/pilot1/PILOT-1-CODEBASE-LAYOUT.md` (структура монорепо), ADR-006/007/018.
- Деньги на UI — `amount_minor` + `currency` через locale-formatter; не хранить/не передавать форматированную валюту как строку.
- Ветка `antigravity/...`, PR в `main`. **Не мержить самому** — приёмка независимым рецензентом (claude), запись на доске `agents/assignments.yaml` до начала работы (операционная модель `docs/pilot1/PILOT-1-AGENT-OPERATING-MODEL.md`).
- Ветвление develop/staging (KRONA-001) — позже; пока feature → `main` через PR.
- Если что-то не определено — писать «не определено» в отчёт, а не выдумывать.
