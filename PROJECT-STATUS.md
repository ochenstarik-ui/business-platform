# Business Platform v2 — Project Status

**Версия:** 2.0  
**Дата:** 2026-08-13  
**Текущая фаза:** Pilot 1 — Specification Baseline  
**Статус:** условно готово к discovery; не готово к полномасштабной feature-разработке

## Готово

- [x] Долгосрочное product vision и архитектурная база.
- [x] Modular Monolith, PostgreSQL, multi-tenancy/RLS, REST, React.
- [x] Event Engine с transactional outbox, retry, idempotency и DLQ.
- [x] Документы по security, testing, observability, backup и deployment.
- [x] ADR-001–ADR-013 приведены в единый актуальный индекс.
- [x] Pilot 1 отделён от future-state платформы.
- [x] Зафиксированы первая вертикаль и два сквозных flow.
- [x] Добавлены мастер-спецификация, coverage matrix и delivery plan.

## До начала feature-разработки

- [ ] Назначить Product Owner и утвердить baseline v2.
- [ ] Привлечь 3–5 design partners из выбранной вертикали.
- [ ] Описать исключения BF-01/BF-02 и state machines.
- [ ] Подготовить OpenAPI 3.1 для Pilot 1 endpoints.
- [ ] Утвердить RBAC/data-scope matrix.
- [ ] Утвердить ERD Pilot 1 и транзакционные границы.
- [ ] Создать benchmark dataset и эталонное окружение NFR.
- [ ] Сформировать команду и пересчитать сроки после discovery.

## Блокеры

| ID | Блокер | Владелец | Условие снятия |
|---|---|---|---|
| BL-001 | Нет подтверждения сценариев реальными пилотными компаниями | Product Owner | интервью и walkthrough с 3–5 design partners |
| BL-002 | Нет исполнимых OpenAPI-контрактов | Tech Lead | contract review для Pilot 1 API |
| BL-003 | Нет детальной матрицы ролей и data scopes | Product + Security | утверждённая authorization matrix |
| BL-004 | NFR не подтверждены benchmark-тестом | Tech Lead/SRE | k6 baseline на эталонном окружении |

## Принятые решения v2

| Область | Решение |
|---|---|
| Первая вертикаль | малый товарный бизнес/e-commerce |
| Pilot 1 | Core + CRM Lite + Catalog/Orders + Inventory Lite + Finance Lite |
| Customer model | Customer — роль CRM Contact/Company |
| API | REST v1; GraphQL не входит в Pilot 1 |
| Деньги | BIGINT minor units + ISO currency code |
| Desktop/mobile/offline | после подтверждения web-пилота |
| Fiscal/tax | внешняя интеграция; не входит в Pilot 1 |
| GDPR audit | минимизация PII + псевдонимизация/анонимизация при законном запросе |

## Следующий контрольный этап

**Discovery Gate:** подтверждены пользователи и процессы, опубликован OpenAPI skeleton, согласованы state machines/ERD/RBAC и пересчитан delivery forecast.
