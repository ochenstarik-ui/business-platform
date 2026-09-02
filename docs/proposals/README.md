# Предложения по решениям (Proposals)

<!-- normative:start -->
> **Reference** · **Pilot 1: Not applicable**  
> Проектные предложения со статусом `Proposed`. Не создают обязательств и не меняют нормативные контракты, пока не приняты владельцем через `REQ` + Product Owner или новый ADR.
<!-- normative:end -->

Каждый документ здесь оформляет один открытый вопрос из `../REVIEW-FINDINGS-2026-08-31.md`: суть, варианты, рекомендация и критерии закрытия. Это заготовки для решения, а не решение.

**Порядок принятия.** Технический вопрос → новый ADR (`Status: Accepted`) + правка профильного контракта `docs/pilot1/` под ревью Tech Lead. Вопрос объёма → `REQ-*` с acceptance criteria в `REQUIREMENTS-COVERAGE.md` + решение Product Owner. После принятия предложение удаляется или помечается `Superseded`.

| Предложение | Тема | Кто решает | Статус |
|---|---|---|---|
| [PA-02](PA-02-payment-lifecycle.md) | Финансовый жизненный цикл: оплата, отмена, возврат | Tech Lead + Product | Proposed |
| [PA-03](PA-03-import-authorization.md) | Права импорта относительно прав на целевые сущности | Product + Security | Proposed |

Ещё не оформлены (см. findings): PA-01 (полнота API), PA-04 часть 2 (машиночитаемые gates), PA-07 (сериализация денег), PA-08 (идемпотентность/конкурентность), PA-09 (события vs транзакция), PA-10 часть 2 (коды ошибок в OpenAPI).

## Backlog

| Документ | Тема | Статус |
|---|---|---|
| [BACKLOG-CRM-FEATURES](BACKLOG-CRM-FEATURES.md) | Зрелые CRM-механики из SugarCRM/Vtiger (кандидаты, не Target Architecture) | Backlog |
