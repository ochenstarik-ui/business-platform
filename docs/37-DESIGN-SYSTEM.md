# Design System

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

Единая дизайн-система Business Platform определяет визуальный язык, стандарты доступности и каталог UI-компонентов для использования во всех приложениях (Admin, POS, Storefront, Courier).

## 1. Философия дизайна

- **Consistent:** Единый опыт взаимодействия во всех модулях платформы.
- **Accessible:** Доступность "из коробки" для всех пользователей (соответствие WCAG 2.1 AA).
- **Professional:** Высокая информационная плотность без визуального шума для B2B/Enterprise.
- **Functional:** Дизайн подчинен решению бизнес-задач, форма следует за функцией.

## 2. Дизайн Токены (Design Tokens)

Строго формализованные значения для конструирования интерфейса, экспортируемые как CSS Custom Properties (`--color-primary`, `--spacing-4`).

### Типографика (Typography)
- **Шрифт:** Inter (без засечек, оптимален для экранов с высокой плотностью данных).
- **Type Scale:**
  - `xs`: 12px (Legal, tiny badges)
  - `sm`: 14px (Secondary text, dense tables)
  - `base`: 16px (Body text, standard inputs)
  - `lg`: 18px (Card titles, subheaders)
  - `xl`: 20px (Modal titles)
  - `2xl`: 24px (Page titles)
  - `3xl`: 30px (Hero subheaders)
  - `4xl`: 36px (Hero headers)

### Система отступов (Spacing Grid)
Сетка кратна 4px (Base unit = 4px).
- 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96px.

### Радиусы скругления (Border Radius)
- `none`: 0px
- `sm`: 4px (Чекбоксы, маленькие теги)
- `md`: 8px (Кнопки, инпуты)
- `lg`: 12px (Карточки, модалки)
- `xl`: 16px (Крупные панели)
- `full`: 9999px (Аватары, badge-dots)

### Тени и переходы (Shadows & Transitions)
- **Shadows:** `sm` (Элементы списков), `md` (Dropdowns), `lg` (Модалки), `xl` (Крупные overlay).
- **Transitions:** `fast` (150ms ease-in-out — hover states), `normal` (200ms — открытия/закрытия), `slow` (300ms — сложные анимации).

## 3. Цветовая палитра (Color Palette)

Платформа спроектирована с подходом **Dark Mode by Default** (темная тема как основная).
Все цвета определены в семантических переменных.

- **Background (Фоны):** `#0F0F11` (app bg), `#161618` (subtle bg), `#1C1C1F` (element bg)
- **Surface (Карточки, панели):** `#242428`, `#2C2C30`
- **Border (Границы):** `#3A3A3F`, `#48484D`
- **Text (Текст):** `#FFFFFF` (headings), `#EBEBEF` (primary), `#A1A1AA` (secondary), `#71717A` (muted/disabled)
- **Primary (Бренд):** `#6366F1` (Indigo), hover `#4F46E5`
- **Semantic:**
  - **Success:** `#22C55E` (Green)
  - **Warning:** `#F59E0B` (Amber)
  - **Error:** `#EF4444` (Red)
  - **Info:** `#3B82F6` (Blue)

## 4. Каталог компонентов (Component Catalog)

Компоненты разрабатываются с учетом различных вариантов (variants), размеров (sizes) и состояний (states).

1. **Button:** 
   - Variants: `primary`, `secondary`, `ghost`, `danger`, `link`.
   - Sizes: `sm`, `md`, `lg`.
   - States: `default`, `hover`, `focus`, `disabled`, `loading`.
2. **Inputs & Forms:**
   - Text, Email, Phone, Number, Password, Search.
   - States: error, disabled, focus-visible.
   - Поддержка `prefix` и `suffix` слотов для иконок.
   - Textarea, Select (Single/Multi), Combobox (с автодополнением).
   - DatePicker, DateRangePicker, Checkbox, Radio, Toggle/Switch.
3. **Data Display:**
   - Badge, Tag, Chip.
   - Avatar (user, company с поддержкой initials fallback).
   - Card (разбитая на `<Card.Header>`, `<Card.Body>`, `<Card.Footer>`).
   - Table (сортировка колонок, выделение строк, массовые действия, виртуальный скролл).
   - Data visualization (Интеграция Recharts: line, bar, pie, area charts).
4. **Overlays & Navigation:**
   - Modal (с backdrop blur, закрытие по `Escape`).
   - Drawer (выдвижные панели left/right).
   - Tooltip, Popover, Dropdown Menu.
   - Toast/Snackbar (Уведомления-всплывашки).
5. **Feedback & States:**
   - Alert/Banner (`info`, `success`, `warning`, `error`).
   - Progress bar, Skeleton loader (вместо спиннеров для загрузки структуры).
   - Empty state (согласованный вид: иконка + заголовок + описание + CTA-кнопка).
   - Error state, Loading state.
6. **Layout & Structuring:**
   - Sidebar, Top nav, Mobile nav, Breadcrumb, Tabs, Accordion.
   - Command palette (Глобальный поиск, вызываемый по `Cmd/Ctrl + K`).

## 5. Система иконок (Icon System)

- **Библиотека:** Используется исключительно **Lucide Icons** (MIT license, консистентная толщина линий, >1000 иконок).
- Запрещено смешивать разные библиотеки иконок.
- Реализован компонент-обертка `<Icon name="..." size="..." color="..." />` для стандартизации вызовов.

## 6. Storybook и Тестирование

- Все компоненты изолированно документируются в Storybook (`packages/ui`).
- Для каждого компонента описаны stories, демонстрирующие все возможные `variant`, `size` и `state`.
- Автоматизированное A11y тестирование в Storybook (a11y-addon).
- Визуальные регрессионные тесты на уровне CI/CD (например, Chromatic/Playwright) для защиты от поломок верстки.

## 7. Темы (Dark/Light Mode)

- Платформа определяет предпочтения по системным настройкам ОС.
- Поддерживается явное переключение пользователем (сохраняется в профиль/localStorage).
- Переключение происходит исключительно за счет смены палитры CSS Custom Properties (без перерендеринга дерева React).

## 8. Адаптивность (Responsive)

- **Mobile-first** подход.
- Брейкпоинты: 
  - `sm`: 640px
  - `md`: 768px (Tablet)
  - `lg`: 1024px (Laptop)
  - `xl`: 1280px (Desktop)
  - `2xl`: 1536px (Large Desktop)
- Адаптивные паттерны:
  - Сайдбар на мобильных устройствах скрывается за меню "гамбургер".
  - Большие таблицы (`Table`) на мобильных экранах трансформируются в списки карточек (`Cards`).
  - Все интерактивные элементы проходят проверку на удобство касания (minimum tap target size = 44x44px).
