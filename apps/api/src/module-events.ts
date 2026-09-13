import { type Result, ValidationError } from '@krona/core';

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

export function buildModuleEventRoutes(
  _input: unknown,
): Result<ModuleEventRoutes, ValidationError> {
  throw new Error('не реализовано');
}
