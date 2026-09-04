# KRONA — авторские спецификации разработки

<!-- normative:start -->
> **Reference** · **Pilot 1: Not applicable**  
> Реализационные ориентиры (постановки в разработку), не нормативные контракты. При конфликте с нормативными `docs/*` и ADR приоритет у последних: объём — по мастер-спецификации, технические решения — по ADR (`../../CONTRIBUTING.md`, `../../architecture-decisions.yaml` → `document_priority`).
<!-- normative:end -->

Серия KRONA-документов описывает, **как** разворачивать «Крону» в код. Ими работают исполнители (Antigravity, Codex). Индекс:

| Документ | О чём | Фаза |
|---|---|---|
| `KRONA-001-INFRASTRUCTURE.md` | Инфраструктура, релизы, updater, backup, rollback | позже (после минимального staging) |
| `KRONA-002-FRONTEND-FOUNDATION.md` | Design System, App Shell, i18n, mock-слой, clickable product | сейчас |
| `KRONA-003-CONFIG-NAV-PROFILES.md` | Конфигурируемые модули, динамическая навигация, Business Profiles | сейчас (вместе с 002) |
| `KRONA-004-AI-CHAT.md` | AI-чат, роли, Contextual AI, AI Wallet, action-уровни | позже (после foundation) |
| `KRONA-COLOR-SYSTEM.md` | Цветовая система v1 (Soft Light по умолчанию + Light + Dark) | сейчас (источник design-tokens) |

Общий план и порядок — `../KRONA-000-DEVELOPMENT-KICKOFF.md`.

## Сверка с нормативной базой (что чему подчиняется)

| Тема KRONA | Нормативный источник | Правило |
|---|---|---|
| Стек, монорепо | ADR-006/007/018 | без изменений; `krona-*` — кодовое имя |
| Entity/Configuration/Module/Entitlement | `11-ENTITY-ENGINE`, `51-CONFIGURATION-ENGINE`, `34-MODULE-SYSTEM`, `53-ENTITLEMENT-ENGINE`, `52-FIELD-TYPES-REFERENCE`, `107-ENTITY-MODULE-BUILDER` | KRONA-003 — UX/навигация и Business Profiles поверх этих движков |
| AI (роли, chat, tools, guardian, provider routing) | `100-AI-GATEWAY`, `101-AI-AGENT-FRAMEWORK`, `102-AI-BUSINESS-TEAM`, ADR-016/017 | KRONA-004 — UX и монетизация поверх; AI не обходит бизнес-логику |
| Цвета/дизайн | `37-DESIGN-SYSTEM`, ADR-014 | KRONA-COLOR-SYSTEM детализирует токены; Soft Light — уточнение default, не смена бренд-палитры |
| Инфра/деплой/обновления | `42-DEPLOYMENT`, `44-UPDATE-ARCHITECTURE`, `93-SERVER-DEPLOYMENT-ARCHITECTURE` | KRONA-001 — конкретная реализация; updater согласуется с `44` |
| Деньги | `07-DATABASE-ARCHITECTURE` §2.5 | `amount_minor` (BIGINT) + `currency`; транспорт денег — открытое решение PA-07 |

## Открытые решения владельца (не решаются агентами)

- **Бренд.** Логотипы и мокапы используют «KRONA». Имя продукта в реестре — `Business Platform` (`branding.product_name = technical_name_until_owner_decision`, проверяется CI). Финализация «Крона» как бренда = отдельный ADR + замена brand-assets + правка `scripts/check-docs.mjs`. До этого «Крона»/`krona-*` — кодовое имя.
- **Первая вертикаль/профиль.** Нормативный Pilot 1 — товарный e-commerce (BF-01). KRONA-003/004 ведут первым **Restaurant/Delivery**. Foundation и CRM-срез (Contacts/Companies/Deals/Tasks) одинаковы для обоих; расхождение начинается на профиль-специфичных модулях (Production/Delivery/POS/Recipes) — решение принимается к моменту профиль-специфичной работы.
