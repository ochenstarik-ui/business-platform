# Отчёт: KRONA-DEV-27 — Отображение значений и карточки сущностей (W-27)

- **Задание:** `agents/antigravity/inbox/KRONA-DEV-27-value-display.md`
- **Агент:** `antigravity-3`
- **Дата:** 2026-09-05
- **Ветка:** `antigravity/krona-dev-27-value-display`

## Что сделано

1. **Компонент отображения денег (`MoneyValue` в `packages/ui/src/components/MoneyValue.tsx`):**
   - Принимает форму `MoneyTransport` из `@krona/core` (`{ amount_minor: string, currency_code: string }`), либо пропсы `amountMinor` и `currencyCode`.
   - Форматирует через `@krona/config/i18n` с сохранением произвольной точности.
   - **Внутри компонента и вспомогательных утилит полностью отсутствуют операции с плавающей точкой и преобразования в `number`** (запрет на `toFixed`, `parseFloat`, `Number(` строго соблюдён).
   - Поддерживает произвольно крупные суммы (включая превышающие `Number.MAX_SAFE_INTEGER`, $2^{53}-1$).
   - При отсутствии/пустоте значения рендерит унифицированный `<EmptyValue />`.

2. **Компоненты дат и времени (`DateValue`, `DateTimeValue`, `RelativeTime`):**
   - `DateValue` (`packages/ui/src/components/DateValue.tsx`): выводит дату через форматтер `formatDate` из `@krona/config/i18n` с обязательной поддержкой явного параметра `timeZone`. Рендерит семантический тег `<time dateTime="...">`.
   - `DateTimeValue` (`packages/ui/src/components/DateTimeValue.tsx`): выводит дату и время через `formatDateTime` из `@krona/config/i18n` с параметром `timeZone`.
   - `RelativeTime` (`packages/ui/src/components/RelativeTime.tsx`): относительное время («5 минут назад», «вчера», «yesterday», «сейчас») на базе `Intl.RelativeTimeFormat` с автоматическим определением локали через `@krona/config/i18n`. В атрибуте `title` выводится полная дата и время.

3. **Бейдж статуса (`StatusBadge` в `packages/ui/src/components/StatusBadge.tsx`):**
   - На входе принимает машинное значение статуса (строка, например: `'active'`, `'completed'`, `'cancelled'`, `'CUSTOM_STATUS'`).
   - Подпись локализуется через `localizeStatus` из `@krona/config/i18n` (ключи `status.*`).
   - Сопоставляет статус с вариантом бейджа `BadgeVariant`:
     - `success`: `active`, `completed`, `success`, `paid`, `won`, `approved`, `done`
     - `warning`: `pending`, `in_progress`, `draft`, `new`, `waiting`
     - `danger`: `inactive`, `cancelled`, `canceled`, `failed`, `error`, `rejected`, `lost`, `blocked`
     - `info`: `processing`, `review`, `in_review`
     - `gold`: `vip`, `premium`, `gold`
     - `default`: все неизвестные/нестандартные статусы.
   - **Неизвестный статус:** отображается как есть (машинное значение), получает вариант `default`, интерфейс не падает и ошибок не выбрасывает.

4. **Единый прочерк отсутствующего значения (`EmptyValue` в `packages/ui/src/components/EmptyValue.tsx`):**
   - Константа `DEFAULT_EMPTY_PLACEHOLDER = '—'` (em-dash, U+2014) объявлена в одном месте (`packages/ui/src/value/formatters.ts`).
   - Компонент снабжён доступным `aria-label` («Не указано» / «Not specified» через ключ `value.notSpecified`).
   - В `DataTable.tsx` захардкоженный прочерк заменён на единую константу `DEFAULT_EMPTY_PLACEHOLDER`.

5. **Карточка «поле → значение» (`DescriptionList` в `packages/ui/src/components/DescriptionList.tsx`):**
   - Семантическая разметка `<dl>`, `<dt>`, `<dd>`.
   - Адаптивная раскладка (параметр `columns: 1 | 2 | 3 | 4`, параметр плотности `density: 'compact' | 'normal' | 'comfortable'`).
   - Длинные значения безопасно переносятся без разрыва контейнера (`overflow-wrap: break-word`, `word-break: break-word`, `min-width: 0`).
   - Доступность для экранного диктора: каждое поле `<dd>` явно связано со своей подписью `<dt>` через `aria-labelledby`.

6. **Локализация (`locales/ru/common.json` и `locales/en/common.json`):**
   - Добавлена секция `value.*` (`empty`, `notSpecified`, `none`).
   - Расширена секция `status.*` (`cancelled`, `inProgress`, `archived`, `failed`, `new`, `paid`) со 100% паритетом между ru и en.

---

## Ответы на обязательные вопросы задания

### 1. Как проверялись крупные суммы (за пределами точности `number`)

В JavaScript тип `number` (IEEE 754 float64) теряет точность для целых чисел, превышающих $2^{53}-1$ (`9007199254740991`). При делении или приведении к `Number` младшие разряды минорных единиц искажаются.

Для предотвращения этого в `packages/ui/src/value/formatters.ts`:
1. Написана функция `minorToDecimalString(amountMinor, digits)`, работающая исключительно со строками:
   - Выделяет знак числа.
   - Нормализует строку и дополняет нулями слева (`padStart`).
   - Разделяет целую часть и дробную часть срезом строки (`slice`).
   - Формирует строковое представление с десятичной точкой (например, минорная строка `'900719925474099205'` при 2 знаках валюты превращается в десятичную строку `'9007199254740992.05'`).
2. В соответствии со стандартом ECMA-402 Intl v3, метод `Intl.NumberFormat.prototype.format` поддерживает форматирование строк произвольной точности. Передача строки `decimalStr` в `Intl.NumberFormat` форматирует разделители групп тысяч и символ валюты с абсолютной точностью.
3. В тесте `packages/ui/tests/value.test.tsx` («strictly preserves precision for amounts exceeding Number.MAX_SAFE_INTEGER») проверяется сумма `900719925474099205` ($9\,007\,199\,254\,740\,992$ рубля и $05$ копеек, где $9\,007\,199\,254\,740\,992 = 2^{53} > \text{MAX\_SAFE\_INTEGER}$).
   Результат форматирования в локали `ru-RU`: `9 007 199 254 740 992,05 ₽`.
   Младшие копейки `,05` не потеряны, старшие разряды не округлены.

### 2. Что происходит с неизвестным статусом

1. Функция `localizeStatus(status)` из `@krona/config/i18n` при отсутствии ключа в словаре возвращает исходную машинную строку `status` как fallback.
2. Функция `getStatusVariant(status)` при неизвестном статусе возвращает вариант `'default'`.
3. Компонент `StatusBadge` выводит исходный текст статуса внутри стандартного бейджа `krona-badge--default`.
4. Никаких исключений (`throw`) не происходит, компонент и карточка не падают.
5. Поведение покрыто тестом `handles unknown status gracefully: displays value as-is and does NOT crash or throw` в `value.test.tsx`.

---

## Результаты проверок

1. `npx tsc --noEmit -p packages/ui/tsconfig.json` — **0 ошибок** (exit code 0, `exactOptionalPropertyTypes: true`).
2. `npx eslint packages/ui` — **0 ошибок** (exit code 0).
3. `grep -rnE "toFixed|parseFloat|Number\(" packages/ui/src/...` по новым файлам — **пусто** (0 совпадений).
4. `grep -rniE "[а-яё]" packages/ui/src/...` по новым файлам — **пусто** (0 совпадений, сырых строк в TSX нет).
5. `grep -rn "krona-" packages/ui/src --include=*.css` — **пусто** (собственных токенов нет).
6. `npx vitest run packages/ui/tests/value.test.tsx` — **24/24 тестов пройдено** (exit code 0).
7. `npx vitest run packages/ui/tests/` — **112/112 тестов UI пройдено** (exit code 0).
8. `npm run check` — **зелёный** (exit code 0: 210 markdown-файлов, redocly lint, turbo build 15/15 пакетов, 295/295 тестов монорепозитория).

## Границы изменений

- Изменения затронули исключительно:
  - `packages/ui/src/value/types.ts` (новые типы для отображения значений)
  - `packages/ui/src/value/formatters.ts` (форматтеры без Number-преобразований)
  - `packages/ui/src/components/EmptyValue.tsx`
  - `packages/ui/src/components/MoneyValue.tsx`
  - `packages/ui/src/components/DateValue.tsx`
  - `packages/ui/src/components/DateTimeValue.tsx`
  - `packages/ui/src/components/RelativeTime.tsx`
  - `packages/ui/src/components/StatusBadge.tsx`
  - `packages/ui/src/components/DescriptionList.tsx`
  - `packages/ui/src/components/DataTable.tsx` (использование единой константы прочерка)
  - `packages/ui/src/index.ts` (экспорт новых компонентов и типов)
  - `packages/ui/tests/value.test.tsx` (тестовый набор)
  - `locales/ru/common.json` и `locales/en/common.json` (ключи `status.*` и `value.*`)
  - `VALIDATION-REPORT.md` (обновление статистики)
- Приложение `apps/admin` не затрагивалось.
