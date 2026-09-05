# Отчёт: KRONA-DEV-14 — проверка полноты локалей в CI (W-14)

- **Задание:** `../inbox/KRONA-DEV-14-locale-parity-check.md`
- **Агент:** grok
- **Дата:** 2026-09-06
- **Ветка:** `grok/krona-dev-14-locale-parity-check`
- **PR:** не открывался (по CRON-AUTONOMY); compare:
  https://git.ochenstarik.ru/ochenstarik/business-platform/compare/main...grok/krona-dev-14-locale-parity-check
- **Rework:** замечание приёмки (CLDR-плюралы + эндонимы) закрыто в `a52f445`

## Что сделано

1. `scripts/check-locales.mjs` — рекурсивный обход деревьев `locales/ru` и `locales/en`:
   - плоские пути ключей и сравнение наборов;
   - **плюрал-группы:** ключи `*_zero|*_one|*_two|*_few|*_many|*_other` группируются по базовому имени (`contacts.count`); парность — на уровне группы; формы внутри локали сверяются с `Intl.PluralRules(locale).resolvedOptions().pluralCategories` (ru: one/few/many/other, en: one/other), не между локалями;
   - пустые строки / `TODO` / `FIXME` на каждом листе;
   - дословная копия кириллицы ru→en с **whitelist** `app.language.*` (эндонимы вроде `app.language.ru = "Русский"`);
   - совпадение плейсхолдеров `{{...}}`;
   - отсутствующий файл-пара;
   - object vs string на одном пути.
2. Шаг **Check locale key parity** в `.github/workflows/validate.yml` (джоба Docs and API contract) — без изменений в rework, уже был.
3. Файлы переводов **не правились**.

## Как сузили эвристики (rework)

| Было (ложные срабатывания) | Стало |
|---|---|
| Требовать одинаковый набор ключей `count_few`/`count_many` в en и ru | Группа `contacts.count` есть в обеих локалях; en обязан иметь только `one`+`other`, ru — `one`+`few`+`many`+`other` |
| Любая дословная кириллица ru==en → ошибка | То же, кроме путей `app.language` / `app.language.*` |

Реальные забытые переводы вне whitelist и лишние/пустые ключи по-прежнему ловятся (кейсы 2–5).

## Чистый прогон (неизменённые locales/)

```
OK: locales parity, 14 файлов, замечаний нет.
```
exit:0

## Пять прогонов из таблицы приёмки

Подмены временные на `locales/en/common.json`, после каждого прогона файл восстановлен. В коммит locales не входили.

### 1. Ничего (чистый репозиторий)

```
OK: locales parity, 14 файлов, замечаний нет.
```
exit:0 — **проходит**

### 2. Лишний ключ верхнего уровня в en

Подмена: `en/common.json` → `__parity_probe_top__: "probe"`.

```
Найдено замечаний: 1 (проверено 14 файлов)

  locales/en/common.json: лишний ключ __parity_probe_top__ (нет в locales/ru/common.json)
```
exit:1 — **падает**

### 3. Пустое значение во вложенном ключе

Подмена: `en/common.json` → `actions.save = ""`.

```
Найдено замечаний: 1 (проверено 14 файлов)

  locales/en/common.json: actions.save: пустое значение
```
exit:1 — **падает**

### 4. Лишний вложенный ключ только в en

Подмена: `en/common.json` → `actions.__parity_probe_nested__: "probe"`.

```
Найдено замечаний: 1 (проверено 14 файлов)

  locales/en/common.json: лишний ключ actions.__parity_probe_nested__ (нет в locales/ru/common.json)
```
exit:1 — **падает**

### 5. Русский текст скопирован в en дословно (не whitelist)

Подмена: `en/common.json` → `actions.save = "Сохранить"` (из ru).

```
Найдено замечаний: 1 (проверено 14 файлов)

  locales/en/common.json: actions.save: английское значение дословно равно русскому (кириллица не переведена)
```
exit:1 — **падает**

## Прочее

- `node scripts/check-docs.mjs` — OK (после `--write-stats` для счётчика 237)
- `node scripts/tasks.mjs validate` — OK
- Ветка qwen не переиспользовалась.
- `i18n` плюралы `t('crm:contacts.count', {count})` не затронуты (только checker).

## Questions

Нет.
