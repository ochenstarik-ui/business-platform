# FND-ADM-12 — «служба недоступна» и показ даты в кабинете: по одному месту

Полоса: codex (пятая, работает одна: и код, и проверки). Ветка: `codex/one-unavailable-check`.

## Что не так

Две вещи размножены по экранам кабинета, тела совпадают до символа:

| Вещь | Сколько копий | Где |
|---|---|---|
| `isUnavailable` | 6 | `directories/DirectoriesScreen.tsx:35`, `fields/FieldsScreen.tsx:30`, `module-settings/ModuleSettingsScreen.tsx:23`, `modules/ModulesScreen.tsx:40`, `records/RecordsScreen.tsx:33`, `team/MembersScreen.tsx:42` |
| `formatSafeDate` | 3 | `crm/CompaniesScreen.tsx:119`, `crm/CompanyCard.tsx:61`, `crm/ContactCard.tsx:69` |

`isUnavailable` решает, показать человеку «служба недоступна» или обычную ошибку — на шести
экранах по-своему. `formatSafeDate` показывает дату в трёх местах CRM.

## Что сделать

1. `isUnavailable` — в один модуль рядом с уже сведённой полосой ошибки, например
   `apps/admin/src/errors/is-unavailable.ts`; шесть копий удалить.
2. `formatSafeDate` — в один модуль, например `apps/admin/src/crm/format-safe-date.ts`;
   три копии удалить. Проверь, нет ли в `packages/ui` уже готового показа даты
   (`toIsoDate`, `DateValue` — FND-UI-13): если экранам нужен человеческий вид, а не ISO, —
   оставь свою функцию, но напиши в отчёте, чем она отличается и почему нельзя взять готовое.
3. Показ даты не должен зависеть от часового пояса и локали хоста: если в `formatSafeDate`
   есть `toLocaleDateString` без явной локали и пояса — это дефект, назови его в отчёте и
   исправь (явная локаль из настроек интерфейса, явный `timeZone`).
4. Границы: только `apps/admin/**`. Пути в сообщениях проверок — с прямой косой, иначе
   проверка падает на Windows и проходит на Linux (этим я уже возвращал FND-ADM-11).

## Проверки, которые надо написать самому

1. Проверки единственности: в `apps/admin/src` по одному определению `isUnavailable` и
   `formatSafeDate`; в отказе — имена файлов.
2. Поведение через **каждый** экран из таблицы: ответ службы «недоступна» даёт человеку
   именно сообщение о недоступности, а прочая ошибка — обычное сообщение об ошибке.
   Для трёх мест CRM: дата показывается в ожидаемом виде, нечитаемая дата не рушит экран.
3. Порчи, по строке `Tests` на каждую:
   - в общем `isUnavailable` всегда возвращать `false` — падают проверки **всех шести**
     экранов;
   - в общем `isUnavailable` всегда возвращать `true` — падают проверки тех же шести;
   - в `formatSafeDate` перестать обрабатывать нечитаемую дату — падают проверки **всех трёх**
     мест CRM;
   - вернуть копию `isUnavailable` в `records/RecordsScreen.tsx` — падает проверка из п.1.

Готово — `npm test` без падений, `npx eslint .` чисто по всему хранилищу.

— ревьюер

## Отчёт Codex

- Сделано: `isUnavailable` сведён в `apps/admin/src/errors/is-unavailable.ts` и подключён к шести экранам и общей полосе ошибок; `formatSafeDate` сведён в `apps/admin/src/crm/format-safe-date.ts` и подключён к трём CRM-представлениям. Формат даты использует язык интерфейса `ru`/`en` и явный `UTC`, нечитаемая строка сохраняется без падения.
- Ветка: `codex/one-unavailable-check`.
- Tests: при `isUnavailable => false` упали проверки всех шести экранов (Directories, Fields, ModuleSettings, Modules, Records, Members); при `isUnavailable => true` упали проверки обычных ошибок тех же шести экранов; без обработки нечитаемой даты упали CompaniesScreen, CompanyCard и ContactCard; копия `isUnavailable` в `records/RecordsScreen.tsx` уронила проверку единственности с именами обоих файлов.
- Проверено: `npm test` — 352 файла прошли, 1 пропущен; 14556 тестов прошли, 1 пропущен. Первый полный прогон дал два таймаута в `apps/api` (Docker/Caddy), их отдельный повтор прошёл 26/26, затем повторный полный `npm test` прошёл. `npx eslint .` — чисто.
- Спорное: `DateValue`/`toIsoDate` из `packages/ui` не использованы, потому что `DateValue` возвращает React-элемент, а эти ячейки ожидают строку; `toIsoDate` даёт машинный ISO-день, а здесь нужен локализованный человеческий вид. Исходный `formatDate(d)` зависел от часового пояса процесса; это исправлено явным `timeZone: 'UTC'`.
