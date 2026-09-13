import { type Result, ValidationError } from '@krona/core';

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

export function buildUiExtensionIndex(_input: unknown): Result<UiExtensionIndex, ValidationError> {
  throw new Error('не реализовано');
}
