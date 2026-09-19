# Post-merge audit — grok — 8c3d1045

- **Аналитик:** grok
- **Диапазон:** `076a3f91d7b505ff01097fa7455ea7f5b73d894c..8c3d1045560b2d954dca80ffc693135f7c73119c`
- **Короткий SHA:** `8c3d1045`
- **Merge tip:** 8c3d1045 — Merge PR #703 ADM-9 — убрать технические имена из форм кабинета (`admin/no-technical-names` → `main`); feature `23e70abc feat(admin): убрать технические имена из форм кабинета (ADM-9)`
- **Объём diff (apps/admin):** `DirectoriesScreen.tsx`, `directories-api-client.ts`, `directories/i18n.ts`, `FieldsScreen.tsx`, `fields-api-client.ts`, `fields/i18n.ts`, `tests/DirectoriesScreen.test.tsx`, `tests/FieldsScreen.test.tsx` (+733/−192); docs: `VALIDATION-REPORT.md` (вторично)
- **Дата:** 2026-09-19 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` (+ `/tmp/audit-8c3d1045.diff`); чтение call sites / JSX вокруг форм и `DirectoryPage`; паритет ключей ru/en по объектам i18n; локальная симуляция `uniqueIdentifier` (кросс-base после truncate) и `String#toLowerCase` для `İ`; сверка с собственными prior `audit-40bef466` (FND-CORE-71) и `audit-81044664` (ADM-8) **только** как carry-forward по затронутым зонам. Vitest/SAST в этом тике не гонялись.

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались. Prior grok audits — формат + carry-forward по slugify / DirectoriesScreen.

## Находки

### 1. Средняя — превью «свободного» опознавателя при ещё пустом taken (форма жива во время loading)

**Суть:** ADM-9 обещает uniqueness через `uniqueIdentifier(..., taken)`, где `taken` = уже загруженные slug/key. Но форма добавления **не блокируется** на время загрузки списка: у справочников `add-directory-form` — соседний `Card` вне ветки `directories.isLoading` (при `items: []` → `takenSlugs = []`); у полей `add-field-form` рендерится рядом с таблицей, пока `fields.isLoading` и `items: []`, при этом `fields.entityTypeId === selectedId` уже выставлен в начале `loadFields` → `takenKeys = []`. Превью показывает базовый slug/key как свободный и `canAdd` становится true; отправка может уйти до прихода taken. Дополнительно: успешный create, аппендящий в state, затем завершение `load*` с полным `setState({ items: result.items })` может затереть только что добавленную строку до следующего refresh (гонка loading vs create).
**Место:** `apps/admin/src/directories/DirectoriesScreen.tsx` ~439–441 (`takenSlugs`/`addSlug`/`canAdd`), ~573–576 vs ~612–617 (loading vs форма); `apps/admin/src/fields/FieldsScreen.tsx` ~300–305 / ~371–377 (`loadFields` обнуляет items при том же entityTypeId; `takenKeys`), ~588–591 vs ~633–640.
**Сценарий отказа:** (1) Пока «Загрузка…», владелец вводит «Товары» / «Гостей» → превью `tovary` / `gostey` без `_2`, хотя в ответе списка уже есть такой slug/key → POST → `slug_taken` / unique violation; UX врёт про «выведен и сделан уникальным». (2) Create успел до конца list-fetch → строка мелькнула и пропала из таблицы после `setDirectories`/`setFields` полным результатом.
**Уверенность:** подтверждено (разбор JSX + useMemo taken + порядок setState в load/create)
**Severity:** средняя

### 2. Средняя — ADM-9 вызывает `uniqueIdentifier` в UI: кросс-base коллизия после truncate снова в кабинете

**Суть:** формы справочника/поля теперь делают `slugifyIdentifier` + `uniqueIdentifier` из `@krona/core` и **отправляют** показанный идентификатор. Дефект FND-CORE-71 / `audit-40bef466`: при занятом `base` кандидат = `base.slice(0, 63-len(suffix)) + '_' + n`; разные длинные основания с общим префиксом после усечения получают **один и тот же** первый свободный кандидат, если его ещё нет в `taken`. В этом merge вызов впервые появляется в `apps/admin` — коллизия достижима из кабинета на длинных (особенно кириллических после транслита) названиях, а не только из unit-тестов core.
**Место:** `apps/admin/src/directories/DirectoriesScreen.tsx` ~36–37 (`deriveSlug`); `apps/admin/src/fields/FieldsScreen.tsx` ~31–32 (`deriveKey`); корень: `packages/core/src/slugify-identifier.ts` ~71–90 (вне diff, но теперь на пути POST).
**Сценарий отказа:** два длинных имени → одно и то же превью `…_2` при одном `taken` → первый POST проходит, второй получает `slug_taken` / конфликт ключа; либо оба клиента (две вкладки) одновременно шлют один candidate. Локальная проба: `taken=['a'*63,'a'*61+'xy']` → оба `uniqueIdentifier` дают `'a'*61+'_2'`.
**Уверенность:** подтверждено (wiring в diff + воспроизведение правила uniqueIdentifier; prior audit-40bef466)
**Severity:** средняя

### 3. Низкая — турецкая `İ` в названии/подписи → превью `i_…` (не `i…`)

**Суть:** тот же pipeline `toLowerCase()` (без locale) для U+0130 даёт `i` + combining dot U+0307; `replace(/[^a-z0-9]+/gu, '_')` превращает точку в `_` → `İstanbul` → `i_stanbul` (vs `Istanbul` → `istanbul`). ADM-9 показывает это read-only в превью и шлёт как slug/key; владелец не может поправить вручную (поле ввода убрано).
**Место:** вызовы `slugifyIdentifier` в `DirectoriesScreen.tsx` ~36–37 / `FieldsScreen.tsx` ~31–32; поведение в `packages/core/src/slugify-identifier.ts` ~36–39 (carry-forward audit-40bef466 #2).
**Сценарий отказа:** справочник/поле с турецкой `İ` получает иной идентификатор и иную uniqueness-ветку, чем визуально тот же «Istanbul»; после ADM-9 исправить slug вручную в форме нельзя.
**Уверенность:** подтверждено (Node `String#toLowerCase` + шаги slugify)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### API payload: технические id уходят, UI только labels

- Directories: `createDirectory({ slug: addSlug, name })` — тело по-прежнему ровно `{ slug, name }`; slug из превью, name — trim ввода. Тест «3» / «4» ловят точное тело и `Object.keys`.
- Fields: `createFieldDefinition({ entity_type_id, key: addKey, field_type, is_required, label })` — key derived, label human; тесты «3» / «3b» на точные ключи тела.
- Скрытых input / ручного slug/key в форме нет (`queryByTestId('*-slug-input'|'*-key-input')` → null).

### XSS / отражение

- Имя/подпись/ошибки/`addSlug`/`addKey` рендерятся как React text / `<code>` children (`{addError}`, `{addSlug}`, `{directory.name}`) — не `dangerouslySetInnerHTML` / не сырой HTML.
- Превью-идентификатор после slugify — только `[a-z0-9_]`; отражение API `message` в alert — текст. XSS-поверхности в diff не добавлены.

### Локали ru/en

- Новые ключи `add.slugPreview|slugHint|emptyName|unslugifiable|reasons.{slug_taken,invalid_slug,invalid_name,invalid_body}` (directories) и `add.labelLabel|labelPlaceholder|keyPreview|keyHint|emptyLabel|unslugifiable|reasons.{invalid_body,not_found}` (fields) — паритет ru/en (36 / 47 листовых ключей, onlyRu/onlyEn пусто).
- Удалены старые `slugLabel`/`keyLabel`/… симметрично в обеих локалях.

### Деньги / bigint / RLS / SQL / секреты

- Денежных путей, SQL, RLS, credential-литералов в code diff нет. Клиенты по-прежнему Bearer через `getAccessToken`; `parseErrorResponse` вынесен/расширен (shape `errors[]`) без секретов.

### Вакуум тестов

- В изменённых `DirectoriesScreen.test.tsx` / `FieldsScreen.test.tsx` нет `skip` / `it.fails` / `xit` / `.only` / `todo`.
- Покрытие усилено: нет input идентификатора; derived slug/key; taken → `_2`; empty/punctuation; отказ API с `reasons.*` и shape `errors[]`. Это не вакуум.
- Пробел: нет теста «submit во время loading / пустой taken» (находка 1) и нет UI-кейса кросс-base truncate / `İ` (находки 2–3).

### Регрессии ADM-8 (carry-forward, этот diff не чинит)

- `parseDirectoryHash` / `decodeURIComponent` — **не в diff** (`navigation.ts` 0 строк); medium из audit-81044664 **сохраняется**.
- `DirectoryPage` по-прежнему рендерит `<FieldsScreen/>` / `<RecordsScreen/>` **без** `key={directory.id}` (~312–315) — medium stale-on-slug-change **сохраняется**; ADM-9 не менял embedding.
- `handleSelect` по-прежнему сбрасывает add-draft (без `setAddKey` — ключа больше нет); низкая «чистка черновика при смене identity handleSelect» не усугублена существенно.

### Docs

- `VALIDATION-REPORT.md` — метаданные комплекта, вне code-аудита.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-8c3d1045` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-8c3d1045.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) Пока `isLoading` / taken ещё не готов — disable формы или не считать uniqueness / не слать POST; не затирать локально добавленный item полным list-response без merge. (2) Закрыть кросс-base `uniqueIdentifier` (FND-CORE-71) до/вместе с UI-derive — иначе кабинет сам генерит коллизии. (3) По желанию: карта/NFKC для U+0130. (4) Carry-forward ADM-8: try/catch `decodeURIComponent`; `key={directory.id}` на embedded Fields/Records. |
| Prior | audit-40bef466: medium uniqueIdentifier + low `İ` — **всплыли в UI** этим merge; audit-81044664: decodeURIComponent + missing React key — **не тронуты, открыты** |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 2            | 0          |
| низкая     | 1            | 0          |
| info       | 0            | 0          |

Код приложения не менялся. PR не открывался.
