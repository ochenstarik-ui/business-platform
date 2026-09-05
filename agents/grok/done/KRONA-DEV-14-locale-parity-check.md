# Отчёт: KRONA-DEV-14 — проверка полноты локалей в CI (W-14)

- **Задание:** `../inbox/KRONA-DEV-14-locale-parity-check.md`
- **Агент:** grok
- **Дата:** 2026-09-06
- **Ветка:** `grok/krona-dev-14-locale-parity-check`
- **PR:** не открывался (по CRON-AUTONOMY); compare:
  https://git.ochenstarik.ru/ochenstarik/business-platform/compare/main...grok/krona-dev-14-locale-parity-check

## Что сделано

1. `scripts/check-locales.mjs` — рекурсивный обход деревьев `locales/ru` и `locales/en`:
   - плоские пути ключей (`actions.save`, …) и сравнение наборов;
   - пустые строки / `TODO` / `FIXME` на каждом листе;
   - дословная копия кириллицы ru→en;
   - совпадение плейсхолдеров `{{...}}`;
   - отсутствующий файл-пара;
   - object vs string на одном пути.
2. Шаг **Check locale key parity** в `.github/workflows/validate.yml` (джоба Docs and API contract), сразу после `check:docs`.
3. Файлы переводов **не правились**.

## Текущее состояние locales/ (без подмен)

Скрипт находит **3** замечания:

1. `locales/en/common.json` — `app.language.ru`: значение дословно `Русский` (кириллица не переведена; в ru то же).
2. `locales/en/crm.json` — нет ключа `contacts.count_few` (есть в ru: `{{count}} контакта`).
3. `locales/en/crm.json` — нет ключа `contacts.count_many` (есть в ru: `{{count}} контактов`).

Чинить здесь не стал — границы задачи только скрипт + CI. Решение за ревьюером: отдельная задача или правка следом.

## Пять прогонов из таблицы приёмки

Подмены делались временно на копии; известные 3 расхождения для изоляции кейсов 2–5 временно нейтрализовались в рабочей копии и **откатывались**. В коммит locales не входили.

### 1. Ничего (чистый репозиторий)

```
Найдено замечаний: 3 (проверено 14 файлов)

  locales/en/common.json: app.language.ru: английское значение дословно равно русскому (кириллица не переведена)
  locales/en/crm.json: нет ключа contacts.count_few (есть в locales/ru/crm.json)
  locales/en/crm.json: нет ключа contacts.count_many (есть в locales/ru/crm.json)
```
exit:1

Ожидание в таблице — «проходит»; фактически красный из‑за трёх реальных расхождений выше. После временной нейтрализации этих трёх тот же прогон даёт `OK: locales parity, 14 файлов, замечаний нет.` (exit 0) — база для кейсов 2–5.

### 2. Лишний ключ верхнего уровня в en

Подмена: `en/common.json` → `__parity_probe_top__: "probe"`.

```
Найдено замечаний: 1 (проверено 14 файлов)

  locales/en/common.json: лишний ключ __parity_probe_top__ (нет в locales/ru/common.json)
```
exit:1

### 3. Пустое значение во вложенном ключе

Подмена: `en/common.json` → `actions.save = ""`.

```
Найдено замечаний: 1 (проверено 14 файлов)

  locales/en/common.json: actions.save: пустое значение
```
exit:1

### 4. Лишний вложенный ключ только в en

Подмена: `en/common.json` → `actions.__parity_probe_nested__: "probe"`.

```
Найдено замечаний: 1 (проверено 14 файлов)

  locales/en/common.json: лишний ключ actions.__parity_probe_nested__ (нет в locales/ru/common.json)
```
exit:1

### 5. Русский текст скопирован в en дословно

Подмена: `en/common.json` → `actions.save = "Сохранить"` (из ru).

```
Найдено замечаний: 1 (проверено 14 файлов)

  locales/en/common.json: actions.save: английское значение дословно равно русскому (кириллица не переведена)
```
exit:1

## Прочее

- `node scripts/check-docs.mjs` — OK
- `node scripts/tasks.mjs validate` — OK
- Ветка qwen не переиспользовалась; скрипт написан заново с рекурсией.

## Questions

Нет. Три расхождения в locales/ ждут решения ревьюера (чинить отдельно или нет).
