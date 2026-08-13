# Подсистема Задач и Проектов (Tasks & Projects)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

## 1. Обзор подсистемы
Подсистема `Tasks & Projects` — универсальный трекер задач и инструмент управления проектами, глубоко интегрированный в ядро Business Platform. Она позволяет планировать работу, учитывать время, настраивать доски (Kanban), а также привязывать задачи к любым сущностям платформы (Сделкам, Заказам, Клиентам).

## 2. Основные сущности (Entities)

### 2.1 Task (Задача)
Базовая единица работы.

*   **Таблица**: `tasks`
*   **Поля**:
    *   `id` (UUID, PK)
    *   `title` (String, NN)
    *   `description` (Rich Text / JSON)
    *   `status` (Enum: `todo`, `in_progress`, `review`, `done`, `cancelled`)
    *   `priority` (Enum: `low`, `medium`, `high`, `critical`)
    *   `parent_task_id` (UUID, FK -> Tasks) — Иерархия (подзадачи)
    *   `project_id` (UUID, FK -> Projects)
    *   `entity_ref_type` (String) — Полиморфная связь (напр. 'Deal', 'Order')
    *   `entity_ref_id` (UUID)
    *   `start_date`, `due_date` (DateTime)
    *   `estimated_hours` (Decimal)
    *   `assignees` (UUID[], FK -> Users) — Исполнители
    *   `watchers` (UUID[], FK -> Users) — Наблюдатели
    *   `tags` (String[])
    *   `custom_fields` (JSONB)

### 2.2 Project (Проект)
Контейнер для задач, бюджета и сроков.

*   **Таблица**: `projects`
*   **Поля**: `id`, `name`, `description`, `status`, `owner_id`, `start_date`, `end_date`, `budget`.
*   Проект может иметь кастомный набор статусов для Kanban-доски (`Task board configuration`).

### 2.3 Checklist & ChecklistItem
Вложенные списки проверок внутри задачи.

*   `Checklist`: `id`, `task_id`, `title`
*   `ChecklistItem`: `id`, `checklist_id`, `text`, `is_completed`, `assigned_to`, `due_date`

### 2.4 TimeLog (Учет времени)
Транзакции затраченного времени.

*   **Таблица**: `time_logs`
*   **Поля**: `id`, `task_id`, `user_id`, `date`, `hours` (Decimal), `description`, `is_billable` (Boolean).

## 3. Жизненный цикл и Статусы (State Machine)

### Task State Machine

```mermaid
stateDiagram-v2
    [*] --> todo: Создана
    todo --> in_progress: Взята в работу
    in_progress --> review: На проверке
    review --> in_progress: Возврат на доработку
    review --> done: Принята
    todo --> done: Быстрое завершение
    todo --> cancelled: Отменена
    in_progress --> cancelled: Отменена
    done --> [*]
    cancelled --> [*]
```

## 4. Виды отображения (Views)
Интерфейс поддерживает множественные представления одних и тех же данных:
1.  **Kanban**: Карточки по статусам. Поддержка drag-and-drop.
2.  **List**: Табличный вид с группировкой, сортировкой и массовыми действиями.
3.  **Calendar**: Отображение задач по `due_date`.
4.  **Gantt**: Таймлайн, визуализация связей (`Dependencies`), расчет критического пути.
5.  **My Tasks**: Глобальный дашборд пользователя со всеми задачами (кросс-проектно).

## 5. Связи и Зависимости (Dependencies)
Задачи могут блокировать друг друга.
*   Типы связей: `Finish-to-Start` (классическая), `Start-to-Start`, `Finish-to-Finish`.
*   При создании связи (сущность `TaskDependency`) происходит **Cycle detection** (проверка на отсутствие циклических блокировок).

## 6. Коммуникация и Уведомления (Comments & Notifications)
*   **Comments**: Богатый текст (Rich text), поддержка прикрепления файлов, реакции (эмодзи).
*   **Mentions**: Использование `@username` автоматически добавляет пользователя в `watchers` и генерирует уведомление.
*   **Notifications**: Отправка событий (Email, Push, In-app) по триггерам: назначение, смена статуса, дедлайн, упоминание в комментарии.

## 7. Глубокая интеграция (Platform Integration)
*   Благодаря `entity_ref`, задача встраивается в сайдбар других модулей. Пример: Находясь в карточке `Customer`, менеджер видит все задачи, связанные с этим клиентом.
*   **Automation**: Модуль автоматизации может слушать события (EventBus) и генерировать задачи. Например, при переходе Deal в стадию "Договор", система из шаблона (`Task template`) автоматически создает задачу "Подготовить договор" на юриста.
