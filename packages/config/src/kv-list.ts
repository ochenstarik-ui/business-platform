/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError } from '@krona/core';

export interface ParseKeyValueListOptions {
  readonly pairDelimiter?: string; // по умолчанию ','
  readonly kvDelimiter?: string;   // по умолчанию '='
}

export function parseKeyValueList(
  raw: string | undefined,
  opts?: ParseKeyValueListOptions,
): Result<Record<string, string>, ValidationError> {
  void raw;
  void opts;
  throw new Error('не реализовано');
}
