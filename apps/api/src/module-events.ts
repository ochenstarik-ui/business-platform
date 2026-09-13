import { err, ok, type Result, ValidationError } from '@krona/core';

export interface ModuleEventDeclaration {
  readonly moduleId: string;
  readonly eventsEmitted: readonly string[];
  readonly eventsConsumed: readonly string[];
}

export interface EventRoute {
  readonly event: string;
  readonly emittedBy: string; // moduleId издателя
  readonly consumedBy: readonly string[]; // moduleId слушателей, по возрастанию
}

export interface ModuleEventRoutes {
  readonly routes: readonly EventRoute[]; // по возрастанию event
  /** события, которые кто-то слушает, но никто не публикует */
  readonly danglingConsumed: readonly string[];
}

/** reverse-DNS: ru.krona.<segment…>, lowercase letters/digits/dots, ≥3 segments */
const MODULE_ID_RE = /^ru\.krona\.[a-z0-9]+(?:\.[a-z0-9]+)*$/;

/** Event format: lowercase segments separated by dots, ≥2 segments */
const EVENT_NAME_RE = /^[a-z0-9]+(?:\.[a-z0-9_]+)+$/;

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

function compareAsc(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function buildModuleEventRoutes(
  input: unknown,
): Result<ModuleEventRoutes, ValidationError> {
  try {
    if (!Array.isArray(input)) {
      return err(new ValidationError({ field: 'modules', reason: 'invalid_type' }));
    }

    if (input.length === 0) {
      return ok(
        Object.freeze({
          routes: Object.freeze([]),
          danglingConsumed: Object.freeze([]),
        }),
      );
    }

    const seenModuleIds = new Set<string>();
    const eventEmitterMap = new Map<string, string>();
    const eventConsumersMap = new Map<string, string[]>();

    for (let i = 0; i < input.length; i++) {
      const item = input[i];

      if (typeof item !== 'object' || item === null || Array.isArray(item)) {
        return err(new ValidationError({ field: 'moduleId', reason: 'invalid_id' }));
      }

      // 1. Validate moduleId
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

      // 3. Validate eventsEmitted array
      if (!hasOwn(item, 'eventsEmitted')) {
        return err(new ValidationError({ field: 'eventsEmitted', reason: 'invalid_type' }));
      }
      const rawEventsEmitted = (item as Record<string, unknown>).eventsEmitted;
      if (!Array.isArray(rawEventsEmitted)) {
        return err(new ValidationError({ field: 'eventsEmitted', reason: 'invalid_type' }));
      }

      // 4. Validate eventsConsumed array
      if (!hasOwn(item, 'eventsConsumed')) {
        return err(new ValidationError({ field: 'eventsConsumed', reason: 'invalid_type' }));
      }
      const rawEventsConsumed = (item as Record<string, unknown>).eventsConsumed;
      if (!Array.isArray(rawEventsConsumed)) {
        return err(new ValidationError({ field: 'eventsConsumed', reason: 'invalid_type' }));
      }

      // Extract short name of moduleId (last segment of reverse-DNS)
      const lastDotIndex = rawModuleId.lastIndexOf('.');
      const shortName = rawModuleId.slice(lastDotIndex + 1);

      // 5. Validate eventsEmitted
      const moduleSeenEmitted = new Set<string>();
      for (let j = 0; j < rawEventsEmitted.length; j++) {
        const rawEvent = rawEventsEmitted[j];

        if (typeof rawEvent !== 'string' || !EVENT_NAME_RE.test(rawEvent)) {
          return err(new ValidationError({ field: 'events', reason: 'invalid_event' }));
        }

        // Check namespace invariant: first segment must equal shortName
        const firstDotIndex = rawEvent.indexOf('.');
        const eventFirstSegment = rawEvent.slice(0, firstDotIndex);
        if (eventFirstSegment !== shortName) {
          return err(
            new ValidationError({ field: 'eventsEmitted', reason: 'event_out_of_namespace' }),
          );
        }

        // Check duplicate within module
        if (moduleSeenEmitted.has(rawEvent)) {
          return err(new ValidationError({ reason: 'duplicate_event' }));
        }
        moduleSeenEmitted.add(rawEvent);

        // Check duplicate emitter across modules
        if (eventEmitterMap.has(rawEvent)) {
          return err(new ValidationError({ field: 'eventsEmitted', reason: 'duplicate_emitter' }));
        }
        eventEmitterMap.set(rawEvent, rawModuleId);
      }

      // 6. Validate eventsConsumed
      const moduleSeenConsumed = new Set<string>();
      for (let j = 0; j < rawEventsConsumed.length; j++) {
        const rawEvent = rawEventsConsumed[j];

        if (typeof rawEvent !== 'string' || !EVENT_NAME_RE.test(rawEvent)) {
          return err(new ValidationError({ field: 'events', reason: 'invalid_event' }));
        }

        // Check duplicate within module
        if (moduleSeenConsumed.has(rawEvent)) {
          return err(new ValidationError({ reason: 'duplicate_event' }));
        }
        moduleSeenConsumed.add(rawEvent);

        let consumers = eventConsumersMap.get(rawEvent);
        if (!consumers) {
          consumers = [];
          eventConsumersMap.set(rawEvent, consumers);
        }
        consumers.push(rawModuleId);
      }
    }

    // Build routes
    const routes: EventRoute[] = [];
    for (const [event, emittedBy] of eventEmitterMap.entries()) {
      const consumers = eventConsumersMap.get(event) ?? [];
      consumers.sort(compareAsc);
      routes.push(
        Object.freeze({
          event,
          emittedBy,
          consumedBy: Object.freeze(consumers),
        }),
      );
    }

    routes.sort((a, b) => compareAsc(a.event, b.event));

    // Build danglingConsumed
    const danglingConsumed: string[] = [];
    for (const event of eventConsumersMap.keys()) {
      if (!eventEmitterMap.has(event)) {
        danglingConsumed.push(event);
      }
    }

    danglingConsumed.sort(compareAsc);

    return ok(
      Object.freeze({
        routes: Object.freeze(routes),
        danglingConsumed: Object.freeze(danglingConsumed),
      }),
    );
  } catch {
    return err(new ValidationError({ field: 'modules', reason: 'invalid_type' }));
  }
}
