# FND-DB-17 — ДОПОЛНЕНИЕ: выборка и счёт всё ещё расходятся на форме отказа

> Полоса `pair2`. Ветка та же, что у FND-DB-17. Новую не создавать.
> Находка пост-мерж аудита `90ff89f5`. Правка маленькая, файл тот же.

## Что осталось

В FND-DB-16 мы свели к общему коду построение `WHERE` и проверку имени таблицы.
Но `buildScopedSelectQuery` до сих пор зовёт `buildWhereEquals` **второй раз**,
своим ранним блоком, и возвращает его ошибку как есть:

```ts
// scoped-select.ts, внутри buildScopedSelectQuery
const whereResult = buildWhereEquals(whereEquals, allowedColumns, 2);
if (!whereResult.ok) {
  return whereResult;            // отдаёт { field: 'where', ... }
}
```

А общий `buildScopedWhere` ту же ошибку приводит к общему виду:

```ts
return err(new ValidationError({ field: 'whereEquals', reason: mappedReason }));
```

Счёт идёт через `buildScopedWhere` и получает `field: 'whereEquals'`.
Выборка обрывается на раннем блоке и отдаёт `field: 'where'`.

Итог: для одного и того же описания с негодной колонкой в `whereEquals` два
построителя называют разные поля. Текст запроса при этом совпадает — расходится
только форма отказа, поэтому в прошлый раз проверка на посимвольное совпадение
`WHERE` этого не поймала.

## Что сделать

Убрать ранний повторный вызов `buildWhereEquals` из `buildScopedSelectQuery`.
Проверка уже сделана внутри `buildScopedWhere`, второй раз она не нужна: это и
лишняя работа, и источник расхождения.

Если ранний блок нужен, чтобы посчитать число плейсхолдеров до построения `WHERE`, —
возьмите это число из результата `buildScopedWhere`, а не из повторной проверки.

## Тесты

Добавьте проверку того же вида, что уже ловит расхождение по таблице: для набора
негодных значений `whereEquals` — колонка вне белого списка, дубликат колонки,
не-строка в наборе — **оба** построителя отдают один и тот же `field` и один и тот же
`reason`. Сравнение результатов друг с другом, а не с заранее записанной строкой.

Существующие проверки FND-DB-14, FND-DB-15 и FND-DB-16 обязаны пройти без правок.
Если какая-то из них ожидала `field: 'where'` от выборки — её нужно поправить, и это
единственное допустимое изменение старых ожиданий; в отчёте укажите, какие именно.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.

## Отчёт кодера (agy2-codex)

- **Ветка:** `pair2/null-in-cursor`
- **Что сделано:**
  1. Убран ранний повторный вызов `buildWhereEquals` из `buildScopedSelectQuery`.
  2. Валидация и построение `whereEquals` полностью делегированы общему `buildScopedWhere`, откуда берутся и ошибки в унифицированном виде (`field: 'whereEquals'`, `reason: 'column_not_allowed' | 'duplicate_column'`), и количество параметров для вычисления начального смещения плейсхолдеров курсора (`baseWhereResult.value.parameterOrder.length + 1`).
  3. Форма отказа по `whereEquals` между выборкой (`buildScopedSelectQuery`) и счётом (`buildScopedCountQuery`) теперь полностью идентична и формируется единым кодом.
- **Что передано тестеру:**
  - Как указано в задании (раздел «Тесты»), старый тест в `packages/db/tests/scoped-select.test.ts` (`Requirement 8: Inherited rules from select-query > whereEquals validation > rejects whereEquals column not in allowedColumns`), ожидавший от выборки `field: 'where'` / `reason: 'field_not_allowed'`, должен быть обновлён на единую форму `{ field: 'whereEquals', reason: 'column_not_allowed' }`.

