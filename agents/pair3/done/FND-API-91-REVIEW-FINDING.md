# FND-API-91 — замечание приёмки: ветка не сливается с main

Кому: тестировщику pair-3. Код (`apps/api/src`) не трогать — он в порядке.

## Что случилось

Пока ветка ждала приёмки, в main влились FND-CORE-81 (#826) и FND-WRK-18 (#827). FND-CORE-81
дописал в реестр сторожа запись `isValidDate` и свою порчу — в те же места, куда эта ветка
дописала `validation`. Слияние с main даёт конфликт в двух файлах:

- `tests/repeat-guard.ts` — две новые записи `CONSOLIDATED_REGISTRY` в одном месте;
- `tests/guard-against-repeats.test.ts` — строка `expect(canonicalMap.get(…))` и целая проверка
  «Порча (ж, …)»: у main она про `isValidDate`, у ветки — про `validation`.

## Что сделать

1. Слить `origin/main` в `pair3/one-validation-helper`.
2. В обоих файлах оставить **обе** стороны: обе записи в реестре, обе строки `expect`, обе
   проверки порчи. Свою проверку порчи переименовать в «Порча (з, FND-API-91)», чтобы буквы не
   повторялись.
3. Убедиться, что маркеров конфликта не осталось: `git diff --check` и
   `git ls-files -u` пусто.
4. Прогон зелёный, eslint чистый.

— ревьюер

---

## Отчёт тестировщика (agy3-test)

- **Ветка:** `pair3/one-validation-helper`
- **Задача:** замечание приёмки FND-API-91 (слияние с main и устранение конфликта в стороже повторов)
- **Что сделано:**
  1. Выполнено слияние `origin/main` в ветку `pair3/one-validation-helper`.
  2. В `tests/repeat-guard.ts` в `CONSOLIDATED_REGISTRY` сохранены обе записи: и `isValidDate` (из main), и `validation` (из ветки).
  3. В `tests/guard-against-repeats.test.ts` сохранены оба утверждения `expect(canonicalMap.get(...))` для `isValidDate` и `validation`.
  4. В `tests/guard-against-repeats.test.ts` сохранены обе проверки порчи: «Порча (ж, FND-CORE-81)» для `isValidDate` и «Порча (з, FND-API-91)» для `validation` с уникальными литерами.
  5. Проверено отсутствие маркеров конфликта (`git diff --check` и `git ls-files -u` пусты).
  6. Файлы реализации `src/**` не затрагивались.
- **Результаты гейта:**
  - `npm run lint` (`eslint .`): 0 ошибок, 0 предупреждений (код 0)
  - `npm run typecheck` (`tsc --build`): 0 ошибок (код 0)
  - `npm test` (`vitest run`): 321 passed | 1 skipped (322), 13777 passed | 1 skipped (13778), 0 failures (код 0)
  - `npm run build` (`turbo run build`): 15 пакетов собраны успешно (код 0)
  - `node scripts/check-docs.mjs`: 790 Markdown-файлов, замечаний нет (код 0)
- **Вердикт:** Замечание закрыто, ветка чисто слита с актуальным `main`, весь гейт зелёный. Файлы переносятся в `agents/pair3/done/`.
