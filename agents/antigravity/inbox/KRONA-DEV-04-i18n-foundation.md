# KRONA-DEV-04 — i18n foundation (Волна 1)

- **Кому:** antigravity-2
- **Дата:** 2026-09-04
- **От кого:** владелец проекта
- **Ветка:** `antigravity/krona-dev-04-i18n`
- **Файл отчёта:** `../done/KRONA-DEV-04-i18n-foundation.md`
- **Зависит от:** KRONA-DEV-01 (каркас) влит в `main`.

## 0. Синхронизация (обязательно)

```bash
git fetch origin
git switch main && git pull --ff-only
git switch -c antigravity/krona-dev-04-i18n
```
Перед push: `git fetch origin && git rebase origin/main`.

## Что нужно сделать

Заложить мультиязычность с первого дня (KRONA-002 §25–44).

1. Библиотека i18n + инициализация; namespaces по доменам (`common`, `navigation`, `crm`, `settings`, `validation`, `errors`, `updates`, …).
2. Языки `ru` (основной) и `en`; структура `locales/ru/*.json`, `locales/en/*.json`.
3. Определение локали: `user.locale → tenant.default_locale → browser → ru`; персист выбора; переключение языка без logout и без потери страницы.
4. Locale-aware форматтеры: даты, числа, валюта (`amount_minor` + `currency` → отображение), проценты; pluralization через plural rules; interpolation.
5. Локализованные `validation.*` и `errors.*` (коды → ключи), enum/status → ключи (machine values не переводятся).
6. Правило против hardcoded UI-строк: только `t('key')`; по возможности — lint-правило/проверка (её можно предложить в отчёте).

## Границы

- **Трогаешь только `packages/config/i18n/**` и `locales/**`.** Не лезь в токены (DEV-03), ui-kit (DEV-05), контракты (DEV-06).
- Не менять корневой конфиг монорепо/CI.
- Компоненты/страницы — не здесь; здесь только слой i18n и словари-заготовки.

## Как проверить результат

- Переключение ru/en меняет строки и персистится; `npm run build` зелёный.
- Даты/числа/валюта/проценты форматируются по локали (тест на паре примеров из KRONA-002 §31–34).
- Pluralization корректна для ru (1/2/5) и en.
- Нет hardcoded UI-строк в слое (доказать grep-ом).

## Контекст и ограничения

- `docs/krona/KRONA-002-FRONTEND-FOUNDATION.md` §25–44 (обязательно), `docs/krona/KRONA-003-CONFIG-NAV-PROFILES.md` §41.
- Деньги — `07-DATABASE-ARCHITECTURE` §2.5 (`amount_minor` BIGINT + currency), не хранить форматированную валюту.
- Ветка `antigravity/...`, PR в `main`, **не мержить самому**, запись в `assignments.yaml` до старта.
- Не определено → «не определено» в отчёт.
