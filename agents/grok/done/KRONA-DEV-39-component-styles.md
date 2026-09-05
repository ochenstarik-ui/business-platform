# Отчёт: KRONA-DEV-39 — оформление интерфейса по цветовой системе (W-39)

- **Задание:** `../inbox/KRONA-DEV-39-component-styles.md`
- **Агент:** grok
- **Дата:** 2026-09-05
- **Ветка:** `grok/krona-dev-39-component-styles`
- **PR:** не открывался (по CRON-AUTONOMY); compare:
  https://git.ochenstarik.ru/ochenstarik/business-platform/compare/main...grok/krona-dev-39-component-styles
- **Commit:** 2660575e30957d51735fe108a857f599e4f90705

## Что сделано

1. **`ThemeProvider`** (`packages/config/src/theme/ThemeProvider.tsx`): при смене `resolvedTheme` на `document.documentElement` выставляются и `data-theme`, и все CSS-переменные из `themeToCssVariables(themes[resolvedTheme])`. Переключение темы меняет цвета без перезагрузки.
2. **`packages/ui/src/styles.css`**: таблица стилей компонентов. Цвета / тени / семантические заливки — только через `var(--krona-*)`. Структурные токены (radius, space, font-size/weight, font-sans, transition, focus-ring) заданы в `:root` файла стилей (не цвета темы).
3. Восстановлен export: `@krona/ui/styles.css` → `./src/styles.css` в `packages/ui/package.json`.
4. Классы собраны из `packages/ui/**/*.tsx`. Для динамических id (`krona-field-*`, `krona-dl-*`, `krona-th-*`) отдельных правил нет — это a11y/id-префиксы, не визуальные классы.
5. Тест W-09 «в ui не должно быть CSS» заменён на проверку: `styles.css` существует, содержит правила `.krona-btn`/`.krona-input`, без raw HEX/rgba в color/background/border-color (только `var(--krona-*)` / transparent / currentColor / inherit).

### Как подключить (для аги1)

```ts
import '@krona/ui/styles.css';
```

Один импорт. Переменные темы приходят из `ThemeProvider` (уже в дереве приложения).

### Состояния

Hover / focus-visible (кольцо `--krona-focus-ring` / danger) / active / disabled / error / loading — в кнопках, полях ввода, чекбоксах, радио, switch, таблице, фильтрах.

### Обе темы

Soft-light / light / dark через `data-theme` + переменные. Preference `system` резолвится в ThemeProvider как и раньше.

## Контраст (WCAG 4.5:1)

Посчитано по soft-light токенам (`packages/config/src/theme/themes.ts`), относительная яркость sRGB.

| Пара | Контраст | Статус |
|---|---|---|
| `text.primary` on `surface.default` | **13.80:1** | ok |
| `text.secondary` on `bg.workspace` | **4.74:1** | ok |
| `button.primaryText` on `button.primaryBg` | **6.06:1** | ok |
| `sidebar.textMuted` on `sidebar.background` | **4.23:1** | ниже 4.5 |
| `text.muted` on `bg.workspace` | **2.98:1** | ниже 4.5 |
| `input.placeholder` on `input.background` | **2.81:1** | ниже 4.5 |
| **`text.disabled` on `surface.default`** | **2.12:1** | **худшая пара** |

**Худшая пара:** `text.disabled` `#AAACA6` на `surface.default` `#F8F6F0` → **2.12:1**. Токены не правил (граница задачи); значение расходится с требованием 4.5:1 для обычного текста. Disabled/muted/placeholder в soft-light системно ниже порога — зафиксировано здесь, не «починено молча».

## Визуальная проверка

`apps/admin` по границам задачи не трогал, поэтому смотрел стили на локальном превью с реальным `styles.css` + переменными soft-light/light/dark (эквивалент экрана входа + списка контактов).

- Soft Light: тёплый кремовый фон (не чистый белый), карточка входа, зелёная primary «Войти», бледные инпуты, ошибка пароля с красной обводкой и текстом.
- Контакты: filter bar, таблица с приглушённым header и чередованием строк, selected row, badges success/warning/danger, info-alert.
- Dark: угольные фоны, светлый текст, приглушённые цветные контролы; переключение туда-обратно без перезагрузки.
- Сломанных «браузерных по умолчанию» контролов на превью не видно (кроме нативного скроллбара).

После `import '@krona/ui/styles.css'` в admin тот же вид должен появиться на LoginScreen / ContactsScreen.

## Verified

```text
turbo typecheck @krona/config + @krona/ui — green
vitest packages/ui (129) + packages/config theme (19) — green
turbo build (monorepo) — green
eslint ThemeProvider — green
raw HEX/rgba in styles.css color decls — none
```

## Not done / долги

- Подключение `import '@krona/ui/styles.css'` в `apps/admin` — полоса аги1.
- Подтянуть контраст `text.disabled` / `text.muted` / placeholder в токенах `@krona/config` (не в этой задаче).
- Алиасы `--krona-color-*` в styles.css только для совместимости с inline-стилями ErrorBoundary/DescriptionList (они ждут `--krona-color-text-primary` вместо `--krona-text-primary`).

## Риски

Без импорта styles.css admin по-прежнему выглядит голым — это ожидаемо до шага аги1.
