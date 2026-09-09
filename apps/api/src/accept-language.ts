import { type Result, ValidationError } from '@krona/core';

export interface LanguageRange {
  readonly tag: string; // напр. 'en-US', 'fr', '*'
  readonly q: number;   // 0..1
}

export function parseAcceptLanguage(
  header: string | undefined,
): Result<LanguageRange[], ValidationError> {
  void header;
  throw new Error('не реализовано');
}
