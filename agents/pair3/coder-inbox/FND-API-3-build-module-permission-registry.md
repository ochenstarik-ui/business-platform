# FND-API-3 — buildModulePermissionRegistry: регистрация прав модулей с изоляцией пространств имён

> Полоса `pair3` (пакет `apps/api`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 п.3 (Permission registry) + `docs/10-PERMISSIONS`.
> НЕ дублировать `hasPermission` (`@krona/core`) и `requirePermission` (`apps/api/src/authorization.ts`) —
> те проверяют права АКТОРА. Эта задача про другое: собрать реестр того, какие права вообще существуют
> и какому модулю они принадлежат. Чистая функция, `server.ts` и `authorization.ts` НЕ трогать.

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/module-permissions.ts`
- **Тесты:** `apps/api/tests/module-permissions.test.ts`

## Зачем (инвариант безопасности)
Модуль объявляет свои права в манифесте (`permissions[]`, `docs/109` §3). Host обязан проверить, что модуль
заявляет права **только в собственном пространстве имён**: модуль `ru.krona.staff` может объявить
`staff.employee.read`, но НЕ `core.admin.all` и НЕ `billing.invoice.write`. Иначе сторонний модуль присвоит
себе права ядра или чужого модуля. Этот инвариант — главное, что здесь проверяется.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export interface ModulePermissionDeclaration {
  readonly moduleId: string;              // 'ru.krona.staff'
  readonly permissions: readonly string[]; // ['staff.employee.read', ...]
}

export interface RegisteredPermission {
  readonly permission: string;
  readonly moduleId: string;
}

export interface ModulePermissionRegistry {
  readonly permissions: readonly RegisteredPermission[]; // отсортированы по permission ↑
}

export function buildModulePermissionRegistry(
  input: unknown,
): Result<ModulePermissionRegistry, ValidationError>;
```

## Требования (тестер проверяет их)
1. `input` не массив → `err(field:'modules', reason:'invalid_type')`. Пустой массив → `ok({ permissions: [] })`.
2. Элемент не объект, либо `moduleId` не строка в reverse-DNS `ru.krona.<segment>` (строчные, ≥3 сегмента) →
   `err(field:'moduleId', reason:'invalid_id')`. `permissions` не массив → `err(field:'permissions', reason:'invalid_type')`.
   Пустой `permissions` у модуля — допустимо (модуль без прав).
3. Формат права: строчные сегменты через точку, `^[a-z0-9]+(?:\.[a-z0-9_]+)+$`, **≥2 сегмента**.
   Не строка / не матч → `err(field:'permissions', reason:'invalid_permission')`.
4. **ИНВАРИАНТ ПРОСТРАНСТВА ИМЁН:** первый сегмент права обязан совпадать с короткой частью `moduleId`
   (последний сегмент reverse-DNS: `ru.krona.staff` → `staff`; `ru.krona.help.desk` → `desk`).
   Иначе → `err(field:'permissions', reason:'permission_out_of_namespace')`.
5. Повтор одного и того же права (в пределах модуля ИЛИ между разными модулями) → `err(reason:'duplicate_permission')`.
6. Дубликат `moduleId` среди элементов → `err(field:'moduleId', reason:'duplicate_module_id')`.
7. Результат отсортирован по `permission` по возрастанию через `<`/`>` (НЕ `localeCompare` — не зависеть от
   локали хоста), детерминированно — тест на воспроизводимость. Результат заморожен (`Object.freeze`), вход не мутируется.
8. Prototype-safe (`Object.prototype.hasOwnProperty.call`, не читать из прототипа). Лишние поля элементов отбрасываются.
9. Возвращать **первую** ошибку. Без `throw` — только `Result`. Ошибка — только `{ field, reason }`,
   **без отражения сырого ввода** (не вставлять имя права/модуля в reason).

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.
Тесты мутационно-чувствительные; обязательно отдельные кейсы на инвариант: `ru.krona.staff` заявляет
`core.admin.all` → `permission_out_of_namespace`; два модуля заявляют одно право → `duplicate_permission`;
порядок результата воспроизводим.

## Границы
Только `apps/api/src/module-permissions.ts` + тесты. `authorization.ts`, `module-route.ts`, `module-mount.ts`,
`server.ts` не трогать. Ветка `pair3/module-permissions`.
