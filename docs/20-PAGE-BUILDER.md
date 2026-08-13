# Архитектура подсистемы Page Builder

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор подсистемы

Page Builder в Business Platform — это визуальный drag-and-drop редактор для создания интерфейсов и верстки страниц. Он тесно интегрирован с CMS и Commerce Engine, позволяя выводить динамические данные из единого хранилища без написания кода. Редактор работает по принципу WYSIWYG (What You See Is What You Get) и генерирует чистый, семантичный, SEO-оптимизированный HTML/CSS.

Паттерн хранения — Canvas Model. Данные страницы хранятся в БД как древовидная JSON-структура, которая при рендере транслируется в HTML-компоненты React.

---

## 2. Canvas Model и Иерархия блоков

Страница строится из вложенных узлов (Nodes). Дерево компонентов строго типизировано.

*   **`Page` (Root)**: Корневой узел, содержит метаданные страницы и массив секций.
*   **`Section`**: Контейнер полной ширины (full-width). Отвечает за фон (цвет, изображение, видео), глобальные отступы (padding) и z-index.
*   **`Container`**: Ограничитель ширины (max-width wrapper). Выравнивает контент по центру, управляет колонками, направлением (Flexbox/CSS Grid).
*   **`Column/Grid`**: Элементы сеточной разметки. Позволяют строить сложные responsive grid-лейауты.
*   **`Block` (Widget)**: Конечный элемент UI (текст, кнопка, картинка), не содержащий вложенных структурных компонентов.

---

## 3. Встроенные виджеты (Built-in Widgets)

Платформа предоставляет богатый набор примитивов и комплексных виджетов:

*   **Базовые**: Text (Heading, Paragraph, Rich Text на базе ProseMirror/TipTap), Image (с responsive scrset, lazy load, lightbox), Button (link, action триггеры, style variants), Video (embed YouTube/Vimeo, HTML5 self-hosted), Spacer/Divider, Icon, Icon Box (иконка + заголовок + текст).
*   **Интерактивные**: Tabs, Accordion/FAQ (с поддержкой Schema.org), Gallery (Masonry, Slider), Counter, Countdown Timer, Map embed, Social Icons.
*   **Продвинутые**: Code block (вставка кастомного HTML/CSS/JS с изоляцией), Form (рендер FormDefinition из CMS), Popup trigger button.
*   **Динамические (Интеграция с подсистемами)**:
    *   **Products**: Сетка/список товаров из Commerce Engine (фильтры по категории, сортировка).
    *   **Blog Posts**: Лента записей из CMS.
    *   **Custom Entity List**: Вывод любых сущностей из Entity Engine (например, сотрудники, портфолио).
*   **Системные**: Navigation (меню), Header/Footer (встраивание template parts).

---

## 4. Динамический биндинг (Dynamic Content Bindings)

Page Builder может работать как с жестко заданным контентом (static), так и выступать в роли шаблонизатора для динамических данных (Dynamic Data).

*   **Текстовые биндинги**: Использование синтаксиса усов (Mustache-like) внутри текстовых полей: `{{post.title}}`, `{{product.price}}`, `{{user.first_name}}`.
*   **Биндинг медиа**: Привязка виджета Image к полю `media` текущего товара или поста.
*   **Условная видимость (Conditional visibility)**: Отрисовка виджета на основе правил: статус авторизации (`is_logged_in`), роль пользователя (`role == 'vip_customer'`), тип устройства.
*   **Динамические циклы (Dynamic loops)**: Назначение виджету (например, карточке) свойства `repeat`. Виджет будет клонирован для каждого элемента из результата Query.
*   **Query Builder**: Визуальный интерфейс для конструирования запроса (выбор типа контента, установка фильтров `where`, сортировки `order by`, лимитов `limit`, пагинации).

---

## 5. Адаптивный дизайн (Responsive Design)

Поддержка концепции Mobile-First или Desktop-First на выбор, с точным контролем на каждом брейкпоинте.

*   **Брейкпоинты (Breakpoints)**:
    *   Mobile: `< 768px`
    *   Tablet: `768px - 1024px`
    *   Desktop: `> 1024px`
*   **Переопределения (Overrides)**: Каждое CSS-свойство виджета (margin, padding, font-size, display) может иметь разные значения для каждого брейкпоинта.
*   **Видимость (Show/Hide)**: Возможность скрыть секцию или виджет на конкретном устройстве (например, скрыть тяжелое видео на мобильных).
*   **Разные лейауты**: Настройка Flex-direction (row на десктопе, column на мобилке) и Grid-структуры.

---

## 6. Глобальные стили (Global Styles)

*   **Design Tokens**: Централизованное управление дизайн-токенами (Цветовые палитры, Типографика, Спейсинги, Радиусы скругления, Тени).
*   **CSS Variables**: Токены транслируются в нативные CSS-переменные (`--color-primary`, `--spacing-md`), что обеспечивает мгновенное применение стилей без пересборки.
*   **Style Guide**: Интеграция с дизайн-системой бренда. Изменение основного цвета в настройках сайта автоматически обновляет все кнопки и ссылки на всех страницах.

---

## 7. Переиспользуемые блоки (Reusable Blocks)

*   **Сохранение**: Любая `Section` или `Container` может быть сохранена в библиотеку блоков.
*   **Глобальные блоки (Global)**: Связаны по ссылке. Изменение глобального блока (например, шапки или баннера акции) в одном месте обновляет его на всех страницах, где он используется.
*   **Локальные блоки (Local)**: Вставляются как независимая копия (detached). Дальнейшие изменения затрагивают только текущую страницу.
*   **Библиотека (Block Library)**: Готовые пресеты (UI Kits) для быстрого старта.

---

## 8. Система шаблонов (Template System)

Полный контроль над структурой сайта с помощью Theme Builder.

*   **Page Templates**: Шаблоны конкретных страниц (Home, About, Contact).
*   **Theme Templates**: Глобальные системные шаблоны (Header, Footer, Single Post, Archive, Search Results, 404 Error, Product Detail, Cart, Checkout).
*   **Условия применения (Template conditions)**: Логика маршрутизации. Например: "Применять шаблон `Product-VIP` только для товаров из категории `Premium`".
*   **Иерархия переопределения (Override hierarchy)**: Специфичный шаблон перекрывает общий. (Например, шаблон конкретного товара важнее шаблона всех товаров).

---

## 9. Функции редактора (Editor Features)

Фокус на Developer Experience и удобстве контент-менеджеров:

*   **Undo/Redo**: Неограниченная история действий в рамках сессии (Command/Ctrl + Z).
*   **Revision History**: Сохранение именованных чекпоинтов (Named snapshots) и автосохранения каждые 30 секунд.
*   **Режимы предпросмотра (Preview)**: Быстрое переключение Desktop/Tablet/Mobile внутри редактора.
*   **Live Preview**: Точный рендеринг в изолированном iframe для предотвращения конфликтов CSS редактора и собираемой страницы.
*   **Publish Workflow**: Процесс: Save Draft -> Preview URL -> Publish.
*   **Коллаборация (Presence)**: Отображение аватарок пользователей, которые сейчас редактируют страницу (защита от коллизий).
*   **Горячие клавиши (Keyboard shortcuts)**: Копирование, вставка, дублирование, удаление, навигация.
*   **Navigator panel**: Древовидное представление структуры страницы (DOM tree) с возможностью drag-and-drop и переименования слоев.
*   **Find & Replace**: Массовый поиск и замена текста или URL-адресов по всей странице.

---

## 10. Производительность (Performance of built pages)

Результат работы Page Builder — высокопроизводительный фронтенд, готовый к высоким нагрузкам.

*   **Clean HTML**: Отсутствие избыточной вложенности (div soup).
*   **Inline Critical CSS**: Экстракция стилей, необходимых для рендера первого экрана, и встраивание их в `<head>`.
*   **Специфичный CSS**: Загрузка стилей только тех виджетов, которые реально присутствуют на странице.
*   **Defer non-critical JS**: Отложенная загрузка скриптов каруселей, интерактивных карт до момента взаимодействия (InteractionObserver).
*   **Оптимизация изображений**: Авто-инъекция `srcset` и `sizes` во время серверного рендера.

---

## 11. Пример структуры виджета (JSON Canvas Model)

```json
{
  "id": "blk_1a2b3c4d",
  "type": "Button",
  "parentId": "col_9f8e7d",
  "props": {
    "text": "Добавить в корзину",
    "url": "",
    "action": "commerce.cart.add",
    "actionPayload": { "productId": "{{product.id}}" },
    "variant": "primary",
    "icon": "shopping-cart"
  },
  "styles": {
    "desktop": {
      "marginTop": "var(--spacing-md)",
      "alignment": "center"
    },
    "mobile": {
      "marginTop": "var(--spacing-sm)",
      "alignment": "stretch",
      "width": "100%"
    }
  },
  "conditions": {
    "visible": "product.inventory.in_stock == true"
  }
}
```

---

## 12. Диаграмма: Архитектура Page Builder

```mermaid
graph TD
    subgraph Frontend [Browser / React SPA]
        Toolbar[Editor Toolbar]
        Panel[Property Panel]
        Navigator[DOM Navigator]
        
        subgraph Iframe [Isolated Live Preview]
            Canvas[Canvas Renderer]
            Widgets[Widget Library]
            Canvas --> Widgets
        end
        
        Toolbar --> Canvas
        Panel --> Canvas
        Navigator -.-> Canvas
    end

    subgraph Backend [Node.js / Platform Core]
        API[Page Builder API]
        Storage[(PostgreSQL JSONB)]
        Cache[(Redis Cache)]
        TemplateEngine[Server-Side Template Engine]
        
        API --> Storage
        API --> Cache
        TemplateEngine --> Storage
    end
    
    Canvas -- Sync State (REST/WS) --> API
    TemplateEngine -.-> |Generates HTML/CSS| FrontendClient[End User Browser]
```
