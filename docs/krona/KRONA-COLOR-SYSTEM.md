# KRONA — Color System v1.0

<!-- normative:start -->
> **Reference** · **Pilot 1: Not applicable**  
> Авторская спецификация разработки (KRONA-серия). Реализационный ориентир, не нормативный контракт: при конфликте с нормативными `docs/*` и ADR приоритет у них (объём и технические решения). Индекс и сверка — `README.md`.
<!-- normative:end -->

**Проект:** Бизнес-экосистема «Крона»  
**Дата:** 2026-09-04  
**Статус:** базовая цветовая система / Design System  
**Основная тема:** Soft Light  
**Принцип:** комфортная работа за монитором 8+ часов, без чисто белых и чисто чёрных больших поверхностей.

---

# 1. Визуальная концепция

Цветовая система строится вокруг трёх ролей:

```text
BRAND
Gold
#B78335

PRODUCT / ACTION
Green
#2F684C

ENVIRONMENT
Warm Neutral
#F3F1EB
```

Принцип:

> Тёплый кремовый фон → графитовая структура → зелёные рабочие действия → золотая идентичность.

Золото — фирменная идентичность.  
Зелёный — основной рабочий UI-цвет.  
Кремовые и графитовые оттенки — среда приложения.

---

# 2. Фирменное золото

| Token | HEX | Использование |
|---|---|---|
| `brand.gold.50` | `#F7F0E3` | едва заметная золотая подложка |
| `brand.gold.100` | `#EFE3CD` | soft gold background |
| `brand.gold.200` | `#E1C99E` | выделенные элементы |
| `brand.gold.300` | `#D1AA6A` | декоративные элементы |
| `brand.gold.400` | `#C39245` | светлое золото |
| **`brand.gold.500`** | **`#B78335`** | основной фирменный золотой |
| `brand.gold.600` | `#9E702D` | hover |
| `brand.gold.700` | `#805923` | active |
| `brand.gold.800` | `#61431D` | тёмные золотые детали |
| `brand.gold.900` | `#443016` | максимально тёмный |

Золото не используется массово для CRUD-кнопок и больших заливок.

---

# 3. Фирменный зелёный

| Token | HEX | Использование |
|---|---|---|
| `brand.green.50` | `#F0F5F1` | очень лёгкая подложка |
| `brand.green.100` | `#DDE9DF` | selected / soft |
| `brand.green.200` | `#BDD4C3` | borders / badges |
| `brand.green.300` | `#8FB59A` | графики |
| `brand.green.400` | `#5D8D6D` | secondary accent |
| **`brand.green.500`** | **`#2F684C`** | primary action |
| `brand.green.600` | `#285A42` | hover |
| `brand.green.700` | `#214B37` | active |
| `brand.green.800` | `#1D3E30` | dark |
| `brand.green.900` | `#183328` | darkest |

---

# 4. Soft Light — основная тема

Тема по умолчанию.

## Фоны и поверхности

| Token | HEX | Назначение |
|---|---|---|
| `bg.app` | **`#EFEEE8`** | внешний фон приложения |
| `bg.workspace` | **`#F3F1EB`** | основная рабочая область |
| `bg.section` | `#F0EEE8` | вторичная зона |
| `surface.default` | **`#F8F6F0`** | карточки |
| `surface.raised` | **`#FBF9F3`** | modal / dropdown / popover |
| `surface.muted` | `#E9E7E0` | вложенный блок |
| `surface.sunken` | `#E5E3DC` | углублённая область |
| `surface.hover` | `#EEECE5` | hover поверхности |
| `surface.selected` | `#E2E9E1` | выбранная строка / объект |
| `surface.disabled` | `#E7E5DF` | disabled |

Правило:

```text
#FFFFFF
НЕ использовать как большую поверхность.
```

---

# 5. Sidebar

| Token | HEX |
|---|---|
| `sidebar.background` | **`#252722`** |
| `sidebar.background.deep` | `#20221E` |
| `sidebar.surface` | `#2B2D27` |
| `sidebar.hover` | `#30332C` |
| `sidebar.active` | **`#34382F`** |
| `sidebar.border` | `#3A3D35` |
| `sidebar.text` | `#D8D8D0` |
| `sidebar.text.secondary` | `#A9ACA3` |
| `sidebar.text.muted` | `#858980` |
| `sidebar.text.active` | **`#F5F0E5`** |
| `sidebar.icon` | `#BFC1B9` |
| `sidebar.icon.active` | `#D4B16D` |
| `sidebar.activeIndicator` | **`#B78335`** |

Активный модуль обозначается мягким изменением фона и тонким золотым indicator.

---

# 6. Текст

| Token | HEX | Назначение |
|---|---|---|
| `text.primary` | **`#252824`** | основной |
| `text.secondary` | **`#686C65`** | вторичный |
| `text.tertiary` | `#7C8078` | дополнительный |
| `text.muted` | **`#8A8D86`** | подписи |
| `text.disabled` | `#AAACA6` | disabled |
| `text.inverse` | `#F4F2EB` | на тёмном фоне |
| `text.brand` | `#805923` | фирменный текст |
| `text.link` | `#2F684C` | ссылка |
| `text.linkHover` | `#214B37` | hover ссылки |

`#000000` не используется как основной текст или большая поверхность.

---

# 7. Границы и разделители

| Token | HEX |
|---|---|
| `border.subtle` | **`#E3E0D7`** |
| `border.default` | **`#D8D5CB`** |
| `border.strong` | `#C6C3B9` |
| `border.focus` | `#5D8D6D` |
| `divider.default` | `#DEDBD2` |
| `divider.strong` | `#CFCCC2` |

---

# 8. Primary Button

| Состояние | HEX |
|---|---|
| Background | **`#2F684C`** |
| Hover | `#285A42` |
| Active | `#214B37` |
| Text | `#F8F6F0` |
| Disabled | `#A9B8AD` |

---

# 9. Secondary Button

| Состояние | HEX |
|---|---|
| Background | `#E9E7E0` |
| Hover | `#DFDDD5` |
| Active | `#D5D2C9` |
| Text | `#252824` |
| Border | `#D8D5CB` |

---

# 10. Brand / Gold Button

Использовать редко: специальные брендовые действия, AI, premium.

| Состояние | HEX |
|---|---|
| Background | `#B78335` |
| Hover | `#9E702D` |
| Active | `#805923` |
| Text | `#FBF8F0` |

---

# 11. Inputs

| Token | HEX |
|---|---|
| `input.background` | **`#F8F6F0`** |
| `input.backgroundHover` | `#FAF8F2` |
| `input.backgroundDisabled` | `#E9E7E0` |
| `input.border` | `#D4D1C7` |
| `input.borderHover` | `#BDBAB0` |
| `input.borderFocus` | **`#5D8D6D`** |
| `input.text` | `#252824` |
| `input.placeholder` | `#92958E` |
| `input.label` | `#555951` |

Focus:

```text
border: #5D8D6D
+ мягкий green focus ring
```

---

# 12. Таблицы

| Token | HEX |
|---|---|
| `table.background` | **`#F8F6F0`** |
| `table.header` | **`#ECEAE3`** |
| `table.headerText` | `#555951` |
| `table.row` | `#F8F6F0` |
| `table.rowHover` | **`#EEEDE6`** |
| `table.rowSelected` | **`#E2E9E1`** |
| `table.rowDisabled` | `#F0EEE9` |
| `table.divider` | `#DEDBD2` |
| `table.footer` | `#F0EEE8` |

Сильную zebra-разметку не использовать.

---

# 13. Верхняя навигация

| Token | HEX |
|---|---|
| `topnav.background` | `#F3F1EB` |
| `topnav.text` | `#686C65` |
| `topnav.textHover` | `#252824` |
| `topnav.textActive` | **`#2F684C`** |
| `topnav.indicator` | **`#2F684C`** |
| `topnav.hover` | `#E9E7E0` |
| `topnav.border` | `#DEDBD2` |

---

# 14. Success

| Token | HEX |
|---|---|
| `success.strong` | `#315F46` |
| `success.default` | **`#3F7557`** |
| `success.soft` | `#DDE9E0` |
| `success.border` | `#B9D1BF` |
| `success.text` | `#315F46` |

---

# 15. Warning

| Token | HEX |
|---|---|
| `warning.strong` | `#865A22` |
| `warning.default` | **`#A8752F`** |
| `warning.soft` | **`#F2E7D3`** |
| `warning.border` | `#DEC59B` |
| `warning.text` | `#80571F` |

---

# 16. Danger / Error

| Token | HEX |
|---|---|
| `danger.strong` | `#87423E` |
| `danger.default` | **`#A6534E`** |
| `danger.soft` | **`#F1DFDC`** |
| `danger.border` | `#DAB6B1` |
| `danger.text` | `#873F3B` |

Яркий `#FF0000` не использовать.

---

# 17. Info

| Token | HEX |
|---|---|
| `info.strong` | `#405F70` |
| `info.default` | **`#527286`** |
| `info.soft` | **`#DFE7EA`** |
| `info.border` | `#BACBD1` |
| `info.text` | `#405F70` |

---

# 18. AI

| Token | HEX |
|---|---|
| `ai.primary` | **`#B78335`** |
| `ai.hover` | `#9E702D` |
| `ai.soft` | **`#EFE3CD`** |
| `ai.surface` | `#F6F0E4` |
| `ai.border` | `#DCC496` |
| `ai.text` | `#6F4C20` |

Пример:

```text
✦ Спросить Крону
```

AI использует фирменное золото, а не отдельную неоновую палитру.

---

# 19. Графики

| № | Token | HEX | Характер |
|---|---|---|---|
| 1 | `chart.1` | **`#3F7557`** | зелёный |
| 2 | `chart.2` | **`#B78335`** | золотой |
| 3 | `chart.3` | `#527286` | серо-синий |
| 4 | `chart.4` | `#8A6F8D` | приглушённый фиолетовый |
| 5 | `chart.5` | `#B16D50` | терракота |
| 6 | `chart.6` | `#6F8060` | оливковый |
| 7 | `chart.7` | `#A08055` | песочно-коричневый |
| 8 | `chart.8` | `#697A78` | slate |
| 9 | `chart.9` | `#98706C` | dusty rose |
| 10 | `chart.10` | `#77726A` | neutral |

Кислотные цвета не использовать.

---

# 20. Badges / Chips

## Neutral

```text
BG      #E9E7E0
Text    #555951
Border  #D8D5CB
```

## Green

```text
BG      #DDE9DF
Text    #315F46
Border  #BDD4C3
```

## Gold

```text
BG      #EFE3CD
Text    #805923
Border  #DFC79C
```

## Warning

```text
BG      #F2E7D3
Text    #80571F
Border  #DEC59B
```

## Danger

```text
BG      #F1DFDC
Text    #873F3B
Border  #DAB6B1
```

---

# 21. Scrollbar

| Token | HEX |
|---|---|
| `scrollbar.track` | `#ECEAE4` |
| `scrollbar.thumb` | `#C6C4BC` |
| `scrollbar.thumbHover` | `#AAA9A2` |
| `scrollbar.darkTrack` | `#252722` |
| `scrollbar.darkThumb` | `#55584F` |

---

# 22. Shadow / Overlay

```css
--shadow-soft: rgba(54, 50, 40, 0.06);
--shadow-medium: rgba(54, 50, 40, 0.10);
--shadow-strong: rgba(42, 39, 31, 0.16);
--overlay: rgba(30, 31, 27, 0.42);
```

Карточкам отдавать предпочтение:

```text
тонкая граница
+
очень слабая тень
```

вместо сильного эффекта парения.

---

# 23. Dark Theme

| Элемент | HEX |
|---|---|
| App background | **`#1D1F1B`** |
| Workspace | **`#22241F`** |
| Sidebar | `#191B18` |
| Surface | **`#292B26`** |
| Raised | `#30322C` |
| Muted surface | `#252722` |
| Border | `#3C3F37` |
| Border subtle | `#34372F` |
| Primary text | **`#E8E6DE`** |
| Secondary text | `#B2B4AC` |
| Muted text | `#888C83` |
| Primary green | `#6F9E7C` |
| Green soft | `#293B30` |
| Gold | **`#C99A4D`** |
| Gold soft | `#403522` |

`#000000` не использовать как большую поверхность.

---

# 24. Light Theme

| Элемент | HEX |
|---|---|
| App | `#F5F4EF` |
| Workspace | **`#F8F7F2`** |
| Surface | `#FCFAF5` |
| Muted | `#EFEEE8` |
| Sidebar light | `#ECEAE3` |
| Border | `#DDDAD1` |
| Text | `#252824` |

Даже Light Theme не использует чистый белый в качестве основного фона.

---

# 25. Сравнение трёх тем

| Token | Light | **Soft Light — Default** | Dark |
|---|---|---|---|
| Workspace | `#F8F7F2` | **`#F3F1EB`** | `#22241F` |
| Surface | `#FCFAF5` | **`#F8F6F0`** | `#292B26` |
| Muted | `#EFEEE8` | **`#E9E7E0`** | `#252722` |
| Text | `#252824` | **`#252824`** | `#E8E6DE` |
| Primary | `#2F684C` | **`#2F684C`** | `#6F9E7C` |
| Gold | `#B78335` | **`#B78335`** | `#C99A4D` |

---

# 26. Запрещённые решения

| Цвет / подход | Решение |
|---|---|
| `#FFFFFF` | ❌ не использовать как большую поверхность |
| `#000000` | ❌ не использовать как большую поверхность |
| `#FF0000` | ❌ не использовать как системный danger |
| Кислотные RGB | ❌ |
| Насыщенный синий SaaS | ❌ как основной бренд |
| Холодный `#F5F7FA` | ❌ как основной фон |
| Большие золотые заливки | ❌ |
| Сильные холодные тени | ❌ |
| Высококонтрастная zebra-таблица | ❌ |

---

# 27. Core Palette

```text
Graphite      #252722
Text          #252824

App           #EFEEE8
Workspace     #F3F1EB
Surface       #F8F6F0
Surface Muted #E9E7E0

Green         #2F684C
Green Soft    #DDE9DF

Gold          #B78335
Gold Soft     #EFE3CD
```

---

# 28. CSS Design Tokens — базовый вариант

```css
:root {
  --krona-bg-app: #EFEEE8;
  --krona-bg-workspace: #F3F1EB;
  --krona-bg-section: #F0EEE8;

  --krona-surface: #F8F6F0;
  --krona-surface-raised: #FBF9F3;
  --krona-surface-muted: #E9E7E0;
  --krona-surface-hover: #EEECE5;
  --krona-surface-selected: #E2E9E1;

  --krona-text-primary: #252824;
  --krona-text-secondary: #686C65;
  --krona-text-muted: #8A8D86;

  --krona-border: #D8D5CB;
  --krona-border-subtle: #E3E0D7;

  --krona-sidebar: #252722;
  --krona-sidebar-hover: #30332C;
  --krona-sidebar-active: #34382F;

  --krona-green: #2F684C;
  --krona-green-hover: #285A42;
  --krona-green-active: #214B37;
  --krona-green-soft: #DDE9DF;

  --krona-gold: #B78335;
  --krona-gold-hover: #9E702D;
  --krona-gold-active: #805923;
  --krona-gold-soft: #EFE3CD;

  --krona-success: #3F7557;
  --krona-warning: #A8752F;
  --krona-danger: #A6534E;
  --krona-info: #527286;
}
```

---

# 29. Правила использования

1. **Soft Light** — тема по умолчанию.
2. Большие поверхности никогда не делать чисто белыми.
3. Большие тёмные поверхности никогда не делать чисто чёрными.
4. Green — основной action color.
5. Gold — фирменный акцент, AI и специальные элементы.
6. Не перегружать интерфейс золотом.
7. Семантические цвета должны быть приглушёнными.
8. Графики должны оставаться различимыми без кислотных цветов.
9. Таблицы оптимизировать под длительную работу.
10. Все цвета в frontend использовать через semantic design tokens, а не прямые HEX в компонентах.

---

# 30. Архитектурное правило

Компонент не должен содержать:

```css
background: #F3F1EB;
```

Вместо этого:

```css
background: var(--krona-bg-workspace);
```

Это позволит централизованно поддерживать:

```text
Light
Soft Light
Dark
High Contrast — в будущем
Custom Tenant Theme — в будущем
```

---

# 31. Итог

**Krona Color System v1.0** должна создавать спокойный, тёплый, профессиональный интерфейс, визуально связанный с золотыми логотипами проекта и рассчитанный на продолжительную ежедневную работу.

Главная формула:

```text
WARM NEUTRAL
+
GRAPHITE
+
WORKING GREEN
+
BRAND GOLD
=
KRONA
```
