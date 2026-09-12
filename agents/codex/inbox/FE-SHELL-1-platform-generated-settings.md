# FE-SHELL-1 (codex) — PlatformGeneratedSettings: рендер настроек модуля из дескриптора

> Исполнитель — **codex** (apps/admin, ветка `codex/*`; solo: реализация + тесты).
> Часть фундамента (frontend host): `docs/FOUNDATION-BUILD-PLAN.md` §2/§5. Это React-компонент слота
> `settings.module` — платформа рендерит настройки модуля из `settings.schema` (`docs/109 §4`, `docs/51`).

- **Пакет:** `apps/admin`
- **Новый файл:** `apps/admin/src/platform/PlatformGeneratedSettings.tsx`
- **Тесты:** `apps/admin/src/platform/PlatformGeneratedSettings.test.tsx` (Vitest + Testing Library, как в существующих тестах admin)

Компонент принимает нормализованный дескриптор настроек (форма как у `NormalizedSettingsSchema`: `groups[] → fields[]`)
и рендерит форму: по группам, по типам полей. Никакого хардкода конкретного модуля — только по дескриптору.

## Контракт props (объяви первым коммитом)
```ts
export type SettingsFieldType = 'text'|'integer'|'boolean'|'date'|'datetime'|'money'|'select'|'multiselect'|'json';
export interface SettingsField { key: string; type: SettingsFieldType; label: string; required: boolean; description?: string; options?: ReadonlyArray<{ value: string; label: string }>; }
export interface SettingsGroup { key: string; label: string; fields: SettingsField[]; }
export interface PlatformGeneratedSettingsProps {
  schema: { groups: SettingsGroup[] };
  values: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
  errors?: Record<string, string>;   // key -> сообщение
  disabled?: boolean;
}
```

## Требования (покрыть тестами)
1. Рендерит группы (label) и внутри — поля по порядку. Пустой `groups` → пустое состояние (без падения).
2. Тип поля → корректный контрол: `text`→input; `integer`/`money`→числовой input (money подписан «в минорных единицах», без float-форматирования на клиенте); `boolean`→checkbox/switch; `date`/`datetime`→соответствующий input; `select`→один из `options`; `multiselect`→множественный; `json`→textarea.
3. `required` помечает поле; `description` показывается как подсказка.
4. `onChange(key, value)` вызывается при изменении с ключом поля и новым значением.
5. `errors[key]` показывается под полем; `disabled` блокирует все контролы.
6. Значения берутся из `values[key]`; отсутствующее — пустой контрол (без падения).
7. Доступность: label связан с контролом (`htmlFor`/`aria`). Компонент — презентационный, без сетевых вызовов.
8. Использовать дизайн-систему admin (существующие компоненты/токены). Если задел под `krona-library` уже есть — согласовать с ним; иначе на текущих компонентах admin.

## Гейт
`npm run lint && npm run typecheck && npm test && npm run build` (в корне репо) — зелёные. Реализуй полностью, тесты — на каждый тип поля + onChange + errors + disabled.

## Границы
Только `apps/admin/src/platform/PlatformGeneratedSettings.tsx` + его тест (и, если нужно, экспорт-строка в индексе admin). Ветка `codex/platform-generated-settings`.
