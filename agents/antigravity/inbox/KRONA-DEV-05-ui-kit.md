# KRONA-DEV-05 — UI-kit: базовые компоненты (Волна 1)

- **Кому:** antigravity-3
- **Дата:** 2026-09-04
- **От кого:** владелец проекта
- **Ветка:** `antigravity/krona-dev-05-ui-kit`
- **Файл отчёта:** `../done/KRONA-DEV-05-ui-kit.md`
- **Зависит от:** KRONA-DEV-01 (каркас) влит в `main`.

## 0. Синхронизация (обязательно)

```bash
git fetch origin
git switch main && git pull --ff-only
git switch -c antigravity/krona-dev-05-ui-kit
```
Перед push: `git fetch origin && git rebase origin/main`.

## Что нужно сделать

Собрать библиотеку базовых компонентов в `packages/ui` (KRONA-002 §13, §17, §45).

1. Компоненты: Button, IconButton, Input, Textarea, Select, Checkbox, Radio, Switch, Modal, Drawer, Popover, Tooltip, Dropdown, Tabs, Card, Badge, Avatar, Pagination, Alert, Toast, Skeleton, EmptyState, ErrorState, LoadingState. (Table/DataGrid, CommandPalette — отдельной задачей позже.)
2. Каждое состояние: default/hover/active/focus/disabled; фокус-кольца видимые.
3. Все цвета — **через design-tokens** (`packages/config/theme`), сырых HEX нет. Если DEV-03 ещё не влит — временно объявить ожидаемые CSS-переменные `--krona-*` и не хардкодить (интеграция при мерже).
4. Все строки — через i18n-обёртку (`t('key')`), никаких hardcoded подписей; ключи-заглушки допустимы.
5. Accessibility baseline: keyboard-навигация, aria-labels, focus states, без «смысла только цветом».
6. Unit-тесты рендера и базового поведения (Vitest).

## Границы

- **Трогаешь только `packages/ui/**`.** Не лезь в токены (`packages/config/theme` — DEV-03), i18n-слой (DEV-04), контракты (DEV-06), App Shell (Волна 2).
- Не менять корневой конфиг монорепо/CI.
- Table/DataGrid, формы-конструкторы, CommandPalette — не здесь.

## Как проверить результат

- `npm run build` и `npm test` зелёные; компоненты типизированы.
- Storybook/демо-страница или тесты показывают каждое состояние.
- `grep` по `packages/ui`: нет сырых HEX и нет hardcoded UI-строк (в отчёте).
- Проверка a11y хотя бы на Button/Input/Modal (клавиатура, aria).

## Контекст и ограничения

- `docs/krona/KRONA-002-FRONTEND-FOUNDATION.md` §13–17, §45, `docs/37-DESIGN-SYSTEM.md`, `docs/krona/KRONA-COLOR-SYSTEM.md`.
- Ветка `antigravity/...`, PR в `main`, **не мержить самому**, запись в `assignments.yaml` до старта.
- Не определено → «не определено» в отчёт.
