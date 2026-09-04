# KRONA-000 — Старт разработки: последовательность и правила

<!-- normative:start -->
> **Reference** · **Pilot 1: Not applicable**  
> Sequencing-план старта. Сводит KRONA-001 (инфраструктура) и KRONA-002 (frontend) с нормативным `pilot1/PILOT-1-DEVELOPMENT-PLAN.md`. Обязательства создают нормативные документы и ADR, на которые ссылается этот план, а не он сам.
<!-- normative:end -->

Документ отвечает на вопрос «с чего начинать и как правильно» для перехода от спецификации к коду. Он не заменяет нормативный план разработки Pilot 1, а связывает его с авторскими постановками серии KRONA (`krona/KRONA-001…004`, `krona/KRONA-COLOR-SYSTEM`; индекс и сверка — `krona/README.md`).

**Новое (2026-09-04):** добавлены KRONA-003 (конфигурируемые модули и **динамическая** навигация: sidebar = модули, top-nav = разделы; Business Profiles, Restaurant первым), KRONA-004 (AI-чат/роли/Contextual AI/AI Wallet — фаза после foundation) и Color System v1 (Soft Light по умолчанию + Light + Dark — источник design-tokens). Это меняет трек B: навигация строится из конфигурации, а не хардкодом.

## 1. Зафиксированные решения

| Решение | Значение | Источник |
|---|---|---|
| Репозиторий кода | Монорепо в `business-platform` (код рядом со спекой) | `adr/ADR-018-code-repository-strategy.md` |
| Стек | Node.js+TS (backend), React+TS (frontend), Turborepo + npm workspaces | ADR-006, ADR-007, `PILOT-1-CODEBASE-LAYOUT` |
| Имя продукта | Business Platform; `krona-*` — кодовое имя до brand-ADR | `branding.product_name` |
| Методология | Frontend-first + Contract-driven + Vertical slices, поверх security-first Foundation | KRONA-002, `PILOT-1-DEVELOPMENT-PLAN` |
| Ветвление | `main` (релизы) · `develop` (интеграция/staging) · `feature/*` · `hotfix/*` | KRONA-001 §8 |

## 2. Главный принцип: два параллельных трека, одно схождение

Ключевое: «frontend-first» не отменяет «security-first». Фронт проектирует контракты; безопасность и изоляция — фундамент, который обязан существовать до реального backend бизнес-фич (аудит §21).

```text
Трек A (backend foundation, security-first):
  F-01 монорепо → F-02 docker → F-04 миграции → F-05 request context → F-06 RLS →
  F-07 auth → F-08 RBAC → F-09 audit → F-10 outbox → F-11 idempotency (+ consumer inbox, PA-09) →
  F-14 /health,/ready → F-15 tenant-isolation suite

Трек B (frontend, KRONA-002 + KRONA-003):
  design tokens (Color System v1: Soft Light default + Light + Dark) → i18n ru/en → themes →
  App Shell (company/project switch, sidebar, header, command palette) →
  **динамическая навигация** (NavigationRenderer из конфигурации: sidebar = модули, top-nav = разделы) →
  DataGrid/Forms → кликабельные Dashboard/CRM/Settings/Update-Center на typed mock service →
  черновики контрактов. AI-модуль (KRONA-004) — отдельной фазой после foundation.

Схождение:
  первый вертикальный срез CRM (Contacts → Companies → Deals → Tasks) на реальном API = Increment A
```

Треки идут одновременно. Контракты из трека B становятся входом для трека A (Definition of Ready — KRONA-002 §64).

## 3. Инфраструктура (KRONA-001) — минимум сначала

Полный updater / Update Center backend / blue-green / SBOM / подписи / rollback — отдельная подсистема (пересекается с `44-UPDATE-ARCHITECTURE`), она **не блокирует** первый деплой. Порядок:

1. **Сейчас:** staging-сервер (Ubuntu + Docker + Caddy + HTTPS), GHCR, `develop` → CI → auto-deploy на `krona.ochenstarik.ru`. Update Center — только frontend-shell на mock (KRONA-002 §55).
2. **Позже (отдельный этап):** production-сервер, Krona Updater (systemd, state machine), release manifest/signatures/SBOM, backup/rollback, Update Center backend.

Причина: строить месяцами релизную машину до появления продукта — неправильно.

## 4. Phase 0 — каркас (следующий шаг после этого плана)

1. `ADR-018` (сделано) → пересобрать **F-01** от текущего `main` (не мержить PR #2 как есть — взять как исходник): Turborepo, TS strict, ESLint `eslint-plugin-boundaries`, Vitest, `apps/{api,worker,admin}`, `packages/{core,db,contracts,ui,config,modules}`.
2. **App-CI** рядом с docs-CI: lint, typecheck, unit, build (docs-проверки сохраняются). Turborepo-кэш, чтобы docs-PR не гоняли кодовые джобы.
3. Каркас i18n и design-tokens подключается в треке B сразу после.

## 5. Схождение — первый срез CRM

CRM выбран первым срезом (KRONA-002 §23–24), потому что затрагивает почти всю платформу: tenants, users, permissions, ownership, projects, contacts, companies, deals, tasks, files, comments, timeline, audit, notifications, search. Совпадает с нормативным **Increment A** (`48-ROADMAP`, `99-PILOT-1-DELIVERY-PLAN`).

Перед реальным backend бизнес-срезов должны быть закрыты применимые открытые контрактные решения (`REVIEW-FINDINGS-2026-08-31`, `proposals/`): для CRM-среза критичны Foundation (auth/RBAC/RLS/audit) и **PA-08** (конкурентность/идемпотентность); **PA-07** (транспорт денег) и **PA-02** (финансовый ЖЦ) нужны к Order/Payment-срезам, не к CRM.

## 6. Что требуется от владельца (вне возможностей агента)

| Нужно | Зачем |
|---|---|
| Ubuntu staging-сервер: аудит, `krona-deploy`, SSH hardening | KRONA-001 §36, §40 Phase A |
| DNS `ochenstarik.ru` (`krona.`, `api.krona.`) | staging-домены, HTTPS |
| Секреты (DB/JWT/API keys/S3/SMTP) серверно, не в Git | KRONA-001 §26, `09-SECURITY` |
| **GitHub Pro** (или публичный репо) | branch protection + Environments (KRONA-001 §37–38) — на free-плане приватного репо недоступно (проверено, HTTP 403) |
| GHCR / Actions secrets, GitHub Environments staging/production | CI/CD, deploy |

Агент подготавливает конфиги (docker-compose, Caddyfile, GitHub Actions, release manifest-шаблон); применение на сервере/DNS/секреты — за владельцем.

## 7. Definition of Done старта (первый милстоун)

Frontend-first милстоун (KRONA-002 §69) + минимальный staging (KRONA-001 §41):

1. Каркас монорепо собирается; app-CI зелёный рядом с docs-CI.
2. `https://krona.ochenstarik.ru` открывает Application Shell на mock: вход, переключение компании/проекта, ru/en, тема, разделы Dashboard/Projects/CRM/Marketing/Analytics/AI-Team/Content/Settings/Update-Center.
3. Нет hardcoded UI-строк; locale/темы сохраняются; даты/числа/валюты локализованы; enums имеют machine values.
4. `develop` → GitHub Actions → auto-deploy на staging → health check.
5. Черновики контрактов (`ProjectsService`, `CRMService`, …) типизированы; mock-слой отделён от UI.

Затем — CRM vertical slice на реальном API (Increment A).

## 8. Порядок задач (сведение KRONA ↔ F-xx)

| Шаг | KRONA | Нормативные задачи | Примечание |
|---|---|---|---|
| Каркас | 001 Phase A/B/C (part) | F-01, F-02, F-13 | монорепо, docker, contract-first |
| Frontend foundation | 002 Phase A–E | — (новый трек B) | design system, i18n, shell, mock |
| Backend foundation | — | F-04…F-11, F-14, F-15 (+ consumer inbox) | security-first, до бизнес-фич |
| Контракты | 002 Phase F | F-13, `api/openapi.yaml` | UX → DTO/errors/permissions |
| CRM срез | 002 Phase G/H | Increment A (BF-01) | frontend ↔ real API |
| Инфра-релизы | 001 Phase D–H | `44-UPDATE-ARCHITECTURE` | отложено за минимальный staging |

## 9. Чего не делать (сводно из обоих документов)

- Не писать весь backend до UX; не делать UI, привязанный к mock JSON напрямую.
- Не откладывать i18n; не hardcode-ить UI-строки; не хранить локализованный текст как machine value.
- Не строить полную релизную машину (updater/blue-green/SBOM) до первого рабочего продукта.
- Не обновлять production из feature/develop/случайного commit — только из подписанного release (KRONA-001 §32).
- Не открывать наружу 5432/6379; секреты — вне Git.

## 10. Следующий шаг

По готовности — **Phase 0**: пересборка F-01 (монорепо-каркас) + app-CI отдельным PR. Инфраструктурная часть стартует, когда владелец предоставит staging-сервер и DNS.

Связанные документы: `adr/ADR-018-code-repository-strategy.md`, `pilot1/PILOT-1-DEVELOPMENT-PLAN.md`, `pilot1/PILOT-1-CODEBASE-LAYOUT.md`, `99-PILOT-1-DELIVERY-PLAN.md`, `48-ROADMAP.md`, `44-UPDATE-ARCHITECTURE.md`, `37-DESIGN-SYSTEM.md`, `REVIEW-FINDINGS-2026-08-31.md`.
