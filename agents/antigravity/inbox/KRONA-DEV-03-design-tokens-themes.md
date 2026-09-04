# KRONA-DEV-03 — Design tokens и три темы (Волна 1)

- **Кому:** antigravity-1
- **Дата:** 2026-09-04
- **От кого:** владелец проекта
- **Ветка:** `antigravity/krona-dev-03-design-tokens`
- **Файл отчёта:** `../done/KRONA-DEV-03-design-tokens-themes.md`
- **Зависит от:** KRONA-DEV-01 (каркас) влит в `main`.

## 0. Синхронизация (обязательно)

```bash
git fetch origin
git switch main && git pull --ff-only
git switch -c antigravity/krona-dev-03-design-tokens
```
Перед push: `git fetch origin && git rebase origin/main`.

## Что нужно сделать

Реализовать цветовую систему «Кроны» как design-tokens и переключение тем. **Источник — `docs/krona/KRONA-COLOR-SYSTEM.md` (перенести токены 1:1).**

1. CSS-переменные `--krona-*` для **трёх тем**: **Soft Light (по умолчанию)**, Light, Dark — все семантические роли (bg/surface/text/border/green/gold/success/warning/danger/info/ai/chart/scrollbar/shadow).
2. Тонкая типобезопасная обёртка доступа к токенам (без сырых HEX в компонентах).
3. `ThemeProvider` + переключатель темы: user preference + system (`prefers-color-scheme`) + persist (localStorage). SSR-safe, если фронт на Next.
4. Готовность к будущему High-Contrast / Custom Tenant Theme (структура токенов это допускает).

## Границы

- **Трогаешь только `packages/config/theme/**`** (и, если нужен hook, `packages/config` — не `packages/ui`). Не лезь в i18n (DEV-04) и ui-kit (DEV-05).
- Компоненты и страницы — не здесь.
- Не менять корневой конфиг монорепо/CI (владелец — DEV-01).

## Как проверить результат

- Импорт токенов типизируется и линтуется; `npm run build` зелёный.
- Демо/тест: переключение Soft Light/Light/Dark меняет переменные; выбор персистится.
- `grep` подтверждает: нет чистого `#FFFFFF`/`#000000` как больших поверхностей и нет сырых HEX вне файла токенов (привести в отчёте).

## Контекст и ограничения

- `docs/krona/KRONA-COLOR-SYSTEM.md` (обязательно), `docs/37-DESIGN-SYSTEM.md`, ADR-014.
- Ветка `antigravity/...`, PR в `main`, **не мержить самому**, запись в `assignments.yaml` до старта.
- Не определено → «не определено» в отчёт.
