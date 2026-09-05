# Отчёт: KRONA-DEV-38 — нормализация и сопоставление данных (W-38)

- **Задание:** `../inbox/KRONA-DEV-38-core-identity-matching.md`
- **Агент:** grok
- **Дата:** 2026-09-05
- **Ветка:** `grok/krona-dev-38-core-identity-matching`
- **PR:** не открывался (по CRON-AUTONOMY); compare:
  https://git.ochenstarik.ru/ochenstarik/business-platform/compare/main...grok/krona-dev-38-core-identity-matching
- **Commit:** f4cadf0526be9eb8f8ef0d68342a95b25cf02603

## Что сделано

Чистая механика в `packages/core/src/identity.ts`. Без БД, без внешних библиотек, без решения о слиянии.

1. **`normalizeEmail`** — trim + lowercase; для `gmail.com` / `googlemail.com` дополнительно снимает `+метку` и точки в локальной части. Остальные домены точки и `+` не трогают.
2. **`normalizePhone(input, defaultCountryCode?)`** — цифры + опциональный код страны параметром. С `+` → `e164`; без кода страны → `e164: null`, `countryCodeApplied: false` (частичная нормализация видна). Ведущий trunk `0` снимается только при применении кода страны.
3. **`identityMatchKey`** — SHA-256 отпечаток по нормализованным email/phone для точного поиска кандидатов; partial-телефон даёт отдельный сигнал `phonePartial`.
4. **`nameSimilarity` / `editDistance` / `findNameCandidates`** — расстояние редактирования после lowercase/пробелов; порог — параметр; перестановка слов через sorted tokens; возвращаются только кандидаты с `similarity`, без флага «это дубль».
5. Экспорт из `packages/core/src/index.ts`; тесты: `packages/core/tests/identity-matching.test.ts` (9 cases).

### Email: что нормализуется и почему

| Правило | Применяется | Почему |
|---|---|---|
| Trim пробелов по краям | всегда | мусор ввода |
| Lowercase local + domain | всегда | DNS case-insensitive; для CRM case-sensitive local почти всегда ложные промахи |
| Снять `+tag` | только Gmail/Googlemail | эти провайдеры игнорируют tag; Yahoo/Outlook — нет |
| Убрать `.` в local | только Gmail/Googlemail | то же; у других доменов точки значимы |
| Punycode / IDN | нет | вне скоупа; риск сломать адрес |

Агрессивная «универсальная» нормализация (точки/`+` везде) сознательно отвергнута: иначе склеятся разные люди на не-Gmail ящиках.

## Verified

```text
eslint (changed) + tsc --build + turbo build + vitest run — green; 418 tests (9 new in identity-matching)
```

## Not done

- Слияние записей / UI решения — вне границ (только кандидаты)
- Forgejo PR (compare URL only)
- Outside `packages/core` except report + assignments

## Questions

1. Нужен ли опциональный `nationalTrunkPrefix` (например RU `8`) рядом с `defaultCountryCode`, или вызывающий сам приводит номер?
2. Хранить ли в ключе несколько email/phone сразу (массив), или один primary достаточно для v1?
