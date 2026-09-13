import { err, ok, type Result, ValidationError } from '@krona/core';

export interface UiExtensionDeclaration {
  readonly moduleId: string;
  readonly uiExtensions: readonly { readonly slot: string; readonly component: string }[];
}

export interface SlotContribution {
  readonly moduleId: string;
  readonly component: string;
}

export interface UiExtensionIndex {
  readonly slots: readonly {
    readonly slot: string;
    readonly contributions: readonly SlotContribution[];
  }[];
}

/** reverse-DNS: ru.krona.<segment…>, lowercase letters/digits/dots, ≥3 segments */
const MODULE_ID_RE = /^ru\.krona\.[a-z0-9]+(?:\.[a-z0-9]+)*$/;

/** slot format: lowercase segments separated by dots, ≥2 segments: ^[a-z0-9]+(?:\.[a-z0-9_]+)+$ */
const SLOT_RE = /^[a-z0-9]+(?:\.[a-z0-9_]+)+$/;

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

function compareAsc(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function buildUiExtensionIndex(input: unknown): Result<UiExtensionIndex, ValidationError> {
  try {
    if (!Array.isArray(input)) {
      return err(new ValidationError({ field: 'modules', reason: 'invalid_type' }));
    }

    if (input.length === 0) {
      return ok(
        Object.freeze({
          slots: Object.freeze([]),
        }),
      );
    }

    const seenModuleIds = new Set<string>();
    const slotContributionsMap = new Map<string, SlotContribution[]>();

    for (let i = 0; i < input.length; i++) {
      const item = input[i];

      if (typeof item !== 'object' || item === null || Array.isArray(item)) {
        return err(new ValidationError({ field: 'moduleId', reason: 'invalid_id' }));
      }

      // 1. Validate moduleId existence and format
      if (!hasOwn(item, 'moduleId')) {
        return err(new ValidationError({ field: 'moduleId', reason: 'invalid_id' }));
      }
      const rawModuleId = (item as Record<string, unknown>).moduleId;
      if (typeof rawModuleId !== 'string' || !MODULE_ID_RE.test(rawModuleId)) {
        return err(new ValidationError({ field: 'moduleId', reason: 'invalid_id' }));
      }

      // 2. Duplicate moduleId check
      if (seenModuleIds.has(rawModuleId)) {
        return err(new ValidationError({ field: 'moduleId', reason: 'duplicate_module_id' }));
      }
      seenModuleIds.add(rawModuleId);

      // 3. Check uiExtensions (missing or undefined or empty is allowed)
      if (!hasOwn(item, 'uiExtensions')) {
        continue;
      }
      const rawUiExtensions = (item as Record<string, unknown>).uiExtensions;
      if (rawUiExtensions === undefined) {
        continue;
      }
      if (!Array.isArray(rawUiExtensions)) {
        return err(new ValidationError({ field: 'uiExtensions', reason: 'invalid_type' }));
      }

      const moduleSeenSlots = new Set<string>();

      for (let j = 0; j < rawUiExtensions.length; j++) {
        const ext = rawUiExtensions[j];

        if (typeof ext !== 'object' || ext === null || Array.isArray(ext)) {
          return err(new ValidationError({ field: 'slot', reason: 'invalid_slot' }));
        }

        // Validate slot
        if (!hasOwn(ext, 'slot')) {
          return err(new ValidationError({ field: 'slot', reason: 'invalid_slot' }));
        }
        const rawSlot = (ext as Record<string, unknown>).slot;
        if (typeof rawSlot !== 'string' || !SLOT_RE.test(rawSlot)) {
          return err(new ValidationError({ field: 'slot', reason: 'invalid_slot' }));
        }

        // Validate component
        if (!hasOwn(ext, 'component')) {
          return err(new ValidationError({ field: 'component', reason: 'invalid_component' }));
        }
        const rawComponent = (ext as Record<string, unknown>).component;
        if (
          typeof rawComponent !== 'string' ||
          rawComponent.length === 0 ||
          /\s/.test(rawComponent)
        ) {
          return err(new ValidationError({ field: 'component', reason: 'invalid_component' }));
        }

        // Check duplicate slot contribution within this module
        if (moduleSeenSlots.has(rawSlot)) {
          return err(new ValidationError({ reason: 'duplicate_slot_contribution' }));
        }
        moduleSeenSlots.add(rawSlot);

        let contributions = slotContributionsMap.get(rawSlot);
        if (!contributions) {
          contributions = [];
          slotContributionsMap.set(rawSlot, contributions);
        }
        contributions.push(
          Object.freeze({
            moduleId: rawModuleId,
            component: rawComponent,
          }),
        );
      }
    }

    // Sort slots ascending by slot name
    const sortedSlotNames = Array.from(slotContributionsMap.keys()).sort(compareAsc);

    const resultSlots = sortedSlotNames.map((slotName) => {
      const contributions = slotContributionsMap.get(slotName)!;
      // Sort contributions within each slot ascending by moduleId
      contributions.sort((a, b) => compareAsc(a.moduleId, b.moduleId));

      return Object.freeze({
        slot: slotName,
        contributions: Object.freeze(contributions),
      });
    });

    return ok(
      Object.freeze({
        slots: Object.freeze(resultSlots),
      }),
    );
  } catch {
    return err(new ValidationError({ field: 'modules', reason: 'invalid_type' }));
  }
}
