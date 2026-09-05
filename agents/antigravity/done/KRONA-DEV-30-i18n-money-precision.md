# KRONA-DEV-30: i18n money precision fix

## Что было сделано:
1. Изучена проблема: ormatCurrency из @krona/config/i18n переводил mount_minor (bigint) в мажорные единицы через Number(), что приводило к потере точности для больших чисел (превышающих Number.MAX_SAFE_INTEGER).
2. Удалены опасные функции mountMinorToMajor и majorToAmountMinor из packages/config/i18n/formatters.ts.
3. Реализована (перенесена из UI-пакета и унифицирована) функция minorToDecimalString в @krona/config/i18n, которая безопасно конвертирует igint или строку в десятичную строку, не прибегая к float.
4. ormatCurrency был переписан: теперь он использует minorToDecimalString и передает строку в Intl.NumberFormat через приведение s unknown as bigint, что поддерживается V8 и корректно форматирует сколь угодно большие значения.
5. Из пакета @krona/ui/src/value/formatters.ts удалена локальная копия minorToDecimalString, теперь она импортируется из @krona/config/i18n (и реэкспортируется обратно для обратной совместимости других модулей, использующих UI-библиотеку).
6. Тесты пакета i18n (packages/config/i18n/tests/i18n.test.ts) обновлены: добавлен тест на форматирование числа 123456789012345678n без потери точности.
7. Проведены полные проверки (
pm run check) — все тесты, линтинг, сборка типов проходят успешно.

## Статус:
- Ветка: ntigravity/krona-dev-30-i18n-money-precision
- Задача переведена в статус in_review в ssignments.yaml.