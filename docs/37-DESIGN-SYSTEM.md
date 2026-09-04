# Design System

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

Единая дизайн-система Business Platform определяет визуальный язык, доступность и UI-контракты для Admin, Storefront, POS, Desktop и Mobile. Техническое название продукта сохраняется до отдельного решения владельца.

> Конкретные design-tokens (палитра, три темы: **Soft Light** по умолчанию + Light + Dark, семантические цвета, компоненты) детализированы в `krona/KRONA-COLOR-SYSTEM.md` — источник для `packages/config`/`packages/ui`. Он уточняет default-тему и токены в рамках baseline ADR-014 (Green primary / Gold accent / Graphite / warm neutral), не меняя бренд-решение.

## 1. Визуальный язык

- **Primary — Green:** глубокие натуральные зелёные оттенки; доверие, устойчивость и операционная ясность.
- **Accent — Gold:** premium/accent элементы, достижения и редкие акценты; не основной цвет длинного текста или обычных CTA.
- **Neutral — Black / Graphite:** текст, навигация и высокий контраст.
- **Background — Warm Beige:** основной фон светлой темы; чистый белый не используется как app background.
- Основная тема — **Light**, спокойная и пригодная для длительной работы. Dark Theme — дополнительная равноправно доступная тема.

Запрещено использовать raw hex/rgb значения непосредственно в компонентах. Компонент обращается только к semantic token; primitive palette доступна исключительно слою темы.

## 2. Цветовые токены

### 2.1 Primitive palette — Light

| Token | Value | Назначение |
|---|---|---|
| `green.900` | `#052E16` | active/maximum contrast |
| `green.800` | `#14532D` | primary |
| `green.700` | `#166534` | hover/success |
| `gold.700` | `#A16207` | gold text/icon on light surface |
| `gold.500` | `#D4A72C` | decorative fill, borders, charts |
| `graphite.950` | `#171A17` | primary text/navigation |
| `graphite.700` | `#52584F` | secondary text |
| `beige.100` | `#F7F1E3` | app background |
| `beige.50` | `#FFFCF5` | surfaces |
| `beige.200` | `#EFE6D2` | subtle background |
| `beige.300` | `#D6CCB8` | borders |

### 2.2 Required semantic tokens

| Semantic token | Light value | Usage |
|---|---|---|
| `brand.primary` | `green.800` | primary actions, selected navigation |
| `brand.primary.hover` | `green.700` | pointer hover |
| `brand.primary.active` | `green.900` | pressed/active state |
| `brand.gold` | `gold.700` | premium/accent text and icons |
| `background.app` | `beige.100` | application canvas |
| `background.surface` | `beige.50` | cards, tables, modals |
| `background.subtle` | `beige.200` | grouped rows, disabled/secondary areas |
| `text.primary` | `graphite.950` | headings and body |
| `text.secondary` | `graphite.700` | supporting text |
| `border.default` | `beige.300` | controls and separators |
| `success` | `#166534` | completed/valid |
| `warning` | `#92400E` | attention, not failure |
| `danger` | `#B91C1C` | destructive/error |
| `info` | `#1D4ED8` | neutral information |

Дополнительные обязательные tokens: `text.on-primary`, `text.on-danger`, `focus.ring`, `overlay.backdrop`, `chart.1`…`chart.8`, `status.*.surface`, `status.*.border`. Theme package экспортирует CSS Custom Properties и типизированный объект для web/native clients.

### 2.3 Контраст

- `text.primary` на `background.app/surface`: не ниже WCAG AA 4.5:1.
- `text.on-primary = #FFFFFF` на `brand.primary`: не ниже 4.5:1.
- `brand.gold` используется как текст только на `background.surface/app`; белый текст на gold запрещён без отдельной contrast-проверки.
- Focus ring имеет контраст не ниже 3:1 к соседнему фону и не кодируется только цветом.
- Статусы всегда содержат icon/label; цвет не является единственным носителем смысла.
- CI выполняет token contrast tests и axe-проверки ключевых экранов.

## 3. Dark Theme

Dark Theme меняет только значения semantic tokens. Рекомендуемый baseline: `background.app #101510`, `background.surface #182018`, `background.subtle #212B21`, `text.primary #F4F2E9`, `text.secondary #BCC4B8`, `border.default #3C493B`, `brand.primary #6EBB7A`, `brand.gold #E3BE5B`.

Выбор темы хранится в профиле; до загрузки профиля применяется системное предпочтение. Переключение не меняет DOM-структуру и не вызывает flash of unthemed content.

## 4. Foundation tokens

- **Typography:** Inter; `xs 12`, `sm 14`, `base 16`, `lg 18`, `xl 20`, `2xl 24`, `3xl 30`, `4xl 36` px.
- **Spacing:** 4px grid: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96.
- **Radius:** `sm 4`, `md 8`, `lg 12`, `xl 16`, `full 9999` px.
- **Motion:** `fast 150ms`, `normal 200ms`, `slow 300ms`; respects `prefers-reduced-motion`.
- **Touch:** target at least 44×44 px; keyboard focus is always visible.
- **Elevation:** semantic `elevation.raised`, `elevation.overlay`, `elevation.modal`; shadows are theme-owned tokens.

## 5. Component contracts

Every component supports documented variants, sizes, disabled/loading/error states, keyboard behavior, accessible name and high-contrast/reduced-motion modes.

### 5.1 Application shell

- **Sidebar:** collapsible, role-aware, grouped navigation, badges, keyboard traversal and mobile drawer mode.
- **Top navigation:** tenant switcher, global search, notifications, help, profile and breadcrumbs.
- **Dashboard:** responsive grid, KPI cards, drill-down actions, date/context filters, empty/error/loading states.

### 5.2 Data work

- **Table/DataGrid:** sorting, selection, bulk actions, pagination/virtualization, sticky header, density modes and row actions.
- **Column selector:** visibility, ordering, pinning, reset and saved user preference.
- **Filters:** quick filters, advanced builder, active chips, clear all and shareable/saved view.
- **Cards:** header/body/footer, interactive and static variants.
- **Charts:** line/bar/area/scatter/pie only when suitable; accessible label/summary, legend, table fallback, semantic series tokens and non-colour differentiation.

### 5.3 Forms and actions

- **Button:** primary, secondary, ghost, danger and link; sm/md/lg; default/hover/focus/active/disabled/loading.
- **Input/Textarea:** label, help, prefix/suffix, required, validation and error summary.
- **Select/Combobox/MultiSelect:** search, async loading, clear, keyboard navigation and virtualized options.
- Checkbox, Radio, Switch, Date/DateRange, FileUpload and MoneyInput use shared validation/focus contracts.

### 5.4 Navigation and overlays

- Tabs, Breadcrumb, Pagination, Accordion and Command Palette.
- Modal with focus trap and return-focus; Drawer; Dropdown; Popover; Tooltip.
- Toast with appropriate live-region politeness, optional action and persistent alternative in notification center.

### 5.5 Feedback

- Badge/Status, Alert/Banner, Progress, Skeleton, Empty, Error and Offline states.
- Semantic statuses map to token pairs `foreground/surface/border`; domain status labels remain domain-owned.

## 6. Domain patterns

| Pattern | Required behavior |
|---|---|
| Kanban | keyboard move alternative, WIP/state indicators, horizontal overflow and compact cards |
| Calendar | day/week/month/agenda, timezone disclosure, collision and keyboard navigation |
| Messenger | channel/thread list, unread/mentions, composer, attachments, delivery states and offline queue |
| Document Inbox | queue filters, preview, source/status/confidence, assignment and bulk triage |
| OCR review | immutable original beside extracted form, field-level confidence, highlight linkage, correction reason and approve/reject |
| Finance | minor-unit formatting, currency disclosure, immutable entries, reconciliation/exception status and destructive-action confirmation |
| POS | touch-first, scan focus, cart/payment states, offline banner, hardware status and recovery actions |
| Mobile | bottom navigation where appropriate, safe areas, offline/sync state, camera/document capture and 44px targets |
| Desktop | native window conventions, update/worker/device status and reconnect diagnostics |

## 7. Responsiveness

Breakpoints: `sm 640`, `md 768`, `lg 1024`, `xl 1280`, `2xl 1536` px. Large tables become task-oriented cards only when information hierarchy is preserved; otherwise use controlled horizontal scrolling and column presets. Sidebar changes to drawer below `lg`.

## 8. Packaging and governance

- Tokens live in a versioned theme package; components live in `packages/ui` or the equivalent approved workspace.
- Storybook documents all variants/states and screen patterns.
- Playwright visual regression covers Light and Dark themes at mobile/desktop widths.
- Raw-colour lint rejects hex/rgb/hsl in component sources except theme definitions and approved data-visualization adapters.
- A token/component change follows semantic versioning and includes migration notes.
- Brand assets and replacement rules are defined in `BRANDING-ARCHITECTURE.md`.
