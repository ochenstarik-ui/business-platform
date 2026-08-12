# Pilot 1 Delivery Plan

Документ задаёт этапы, ориентиры и stage gates верхнего уровня. Декомпозиция до задач с идентификаторами, зависимостями, критическим путём, рисками и метриками — в [`pilot1/PILOT-1-DEVELOPMENT-PLAN.md`](pilot1/PILOT-1-DEVELOPMENT-PLAN.md).

## 1. Принцип поставки

План использует вертикальные инкременты. Сроки уточняются после формирования команды и технического discovery; недели ниже — порядок и контрольные точки, а не коммерческое обязательство.

## 2. Этапы

| Этап | Ориентир | Результат | Exit criteria |
|---|---:|---|---|
| Discovery | 2–3 недели | 3–5 design partners, OpenAPI skeleton, UX-прототипы, benchmark dataset | сценарии и контракты утверждены |
| Foundation | 4–6 недель | repo/CI, tenant/auth/RBAC, migrations, audit, outbox, UI shell | isolation suite и deployment проходят |
| Increment A | 4–6 недель | Contact/Company/Deal/Task | BF-01 до Won Deal проходит E2E |
| Increment B | 5–7 недель | Product/Order/Stock receipt/reservation | подтверждение заказа и дефицит проходят E2E |
| Increment C | 4–6 недель | payment, shipment, return, Finance Ledger/Cash Flow | BF-02 и reconciliation проходят E2E |
| Hardening | 3–4 недели | performance, restore drill, security review, import, onboarding | AC-001–AC-009 выполнены |
| Pilot | 8 недель | работа design partners и сбор метрик | AC-010 и продуктовые метрики оценены |

Ориентир до начала пилота: **22–32 недели** для одной кросс-функциональной команды после discovery. Диапазон должен быть пересчитан по velocity после двух первых итераций.

## 3. Рекомендуемый состав команды

- Product Owner — 1;
- Tech Lead/Architect — 1;
- Backend — 3–4;
- Frontend — 2;
- QA automation — 1–2;
- Product designer — 1;
- DevOps/SRE — 0.5–1;
- Business analyst/domain expert — 1.

## 4. Обязательные discovery-результаты

1. Карты BF-01/BF-02 с исключениями и ответственными ролями.
2. OpenAPI для Contacts, Deals, Orders, Reservations, Payments и Shipments.
3. State machines Order, Payment, Reservation и Shipment.
4. ERD Pilot 1 с транзакционными границами.
5. Матрица RBAC и data scopes.
6. Нагрузочный профиль и эталонное окружение.
7. План миграции данных пилотных компаний.

## 5. Stage gates

- **Gate A — Scope:** первая вертикаль и два flow подтверждены.
- **Gate B — Architecture:** Critical ADR/decisions закрыты, контракты готовы.
- **Gate C — Feature complete:** два flow проходят E2E.
- **Gate D — Production ready:** security, performance и restore gates пройдены.
- **Gate E — Product evidence:** пилотные метрики позволяют решить Scale / Iterate / Stop.

## 6. После Pilot 1

Следующий модуль выбирается по данным пилота. Предварительный порядок: Procurement Lite или CMS storefront integration, затем Automation Lite и базовые dashboards. POS/offline, native clients и отраслевые платформы не запускаются до подтверждения базовой модели.
