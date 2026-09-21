/**
 * FND-API-83: Куча А (заготовка вперёд задачи, удалять запрещено).
 * Разрешение вкладов модулей в слоты UI расширений с фильтрацией по доступным правам.
 * Задача плана: С-6 / Раздел 5 (Интеграция UI расширений модулей с правами арендатора).
 */
import { err, ok, type Result, ValidationError } from '@krona/core';
import { type UiExtensionIndex, type SlotContribution } from './ui-extensions.js';

export interface ResolvedSlot {
  readonly slot: string;
  /** Вклады модулей, доступных вызывающему. Порядок — как в указателе. */
  readonly contributions: readonly SlotContribution[];
  /** Сколько вкладов отброшено по доступу. Число, без имён. */
  readonly hiddenCount: number;
}

function hasOwn(obj: object, prop: string | number | symbol): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

function isValidUiExtensionIndex(index: unknown): index is UiExtensionIndex {
  if (typeof index !== 'object' || index === null || Array.isArray(index)) {
    return false;
  }
  if (!hasOwn(index, 'slots')) {
    return false;
  }
  const slots = (index as Record<string, unknown>).slots;
  if (!Array.isArray(slots)) {
    return false;
  }
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (typeof s !== 'object' || s === null || Array.isArray(s)) {
      return false;
    }
    if (!hasOwn(s, 'slot') || typeof (s as Record<string, unknown>).slot !== 'string') {
      return false;
    }
    if (
      !hasOwn(s, 'contributions') ||
      !Array.isArray((s as Record<string, unknown>).contributions)
    ) {
      return false;
    }
    const contributions = (s as Record<string, unknown>).contributions as unknown[];
    for (let j = 0; j < contributions.length; j++) {
      const c = contributions[j];
      if (typeof c !== 'object' || c === null || Array.isArray(c)) {
        return false;
      }
      if (!hasOwn(c, 'moduleId') || typeof (c as Record<string, unknown>).moduleId !== 'string') {
        return false;
      }
      if (!hasOwn(c, 'component') || typeof (c as Record<string, unknown>).component !== 'string') {
        return false;
      }
    }
  }
  return true;
}

export function resolveSlotContributions(
  index: UiExtensionIndex,
  slot: unknown,
  allowedModuleIds: readonly string[],
): Result<ResolvedSlot, ValidationError> {
  try {
    // 1. index validation
    if (!isValidUiExtensionIndex(index)) {
      return Object.freeze(
        err(
          new ValidationError(
            Object.freeze({
              field: 'index',
              reason: 'invalid_type',
            }),
          ),
        ),
      );
    }

    // 2. slot validation
    if (typeof slot !== 'string' || slot.length === 0 || slot.trim() !== slot) {
      return Object.freeze(
        err(
          new ValidationError(
            Object.freeze({
              field: 'slot',
              reason: 'invalid_value',
            }),
          ),
        ),
      );
    }

    // 3. allowedModuleIds validation
    if (!Array.isArray(allowedModuleIds)) {
      return Object.freeze(
        err(
          new ValidationError(
            Object.freeze({
              field: 'allowedModuleIds',
              reason: 'invalid_type',
            }),
          ),
        ),
      );
    }
    for (let i = 0; i < allowedModuleIds.length; i++) {
      if (!hasOwn(allowedModuleIds, i) || typeof allowedModuleIds[i] !== 'string') {
        return Object.freeze(
          err(
            new ValidationError(
              Object.freeze({
                field: 'allowedModuleIds',
                reason: 'invalid_type',
              }),
            ),
          ),
        );
      }
    }

    // 4. Find the target slot
    let targetSlotEntry:
      | { readonly slot: string; readonly contributions: readonly SlotContribution[] }
      | undefined;

    const slots = index.slots;
    for (let i = 0; i < slots.length; i++) {
      if (hasOwn(slots, i)) {
        const entry = slots[i];
        if (
          entry &&
          typeof entry === 'object' &&
          hasOwn(entry, 'slot') &&
          entry.slot === slot
        ) {
          targetSlotEntry = entry;
          break;
        }
      }
    }

    if (!targetSlotEntry) {
      const emptySlot: ResolvedSlot = Object.freeze(
        Object.assign(Object.create(null), {
          slot,
          contributions: Object.freeze([]),
          hiddenCount: 0,
        }),
      );
      return Object.freeze(ok(emptySlot));
    }

    // 5. Filter contributions by allowedModuleIds
    const allowedSet = new Set(allowedModuleIds);
    const keptContributions: SlotContribution[] = [];
    let hiddenCount = 0;

    const contributions = targetSlotEntry.contributions;
    for (let i = 0; i < contributions.length; i++) {
      if (hasOwn(contributions, i)) {
        const item = contributions[i];
        if (item && typeof item === 'object' && hasOwn(item, 'moduleId')) {
          const moduleId = item.moduleId;
          if (typeof moduleId === 'string') {
            if (allowedSet.has(moduleId)) {
              keptContributions.push(
                Object.freeze(
                  Object.assign(Object.create(null), {
                    moduleId,
                    component: item.component,
                  }),
                ),
              );
            } else {
              hiddenCount++;
            }
          }
        }
      }
    }

    const resolved: ResolvedSlot = Object.freeze(
      Object.assign(Object.create(null), {
        slot,
        contributions: Object.freeze(keptContributions),
        hiddenCount,
      }),
    );

    return Object.freeze(ok(resolved));
  } catch {
    return Object.freeze(
      err(
        new ValidationError(
          Object.freeze({
            field: 'index',
            reason: 'invalid_type',
          }),
        ),
      ),
    );
  }
}
