/* eslint-disable boundaries/dependencies */
import {
  type Result,
  type ValidationError,
} from '@krona/core';

export const CABINET_URL_ENV = 'CABINET_BASE_URL';

export function parseCabinetBaseUrl(_value: unknown): Result<string, ValidationError> {
  throw new Error('не реализовано');
}

export function readCabinetBaseUrl(
  _env: Readonly<Record<string, string | undefined>>,
): Result<string, ValidationError> {
  throw new Error('не реализовано');
}

export function buildCabinetLink(
  _baseUrl: string,
  _path: string,
): Result<string, ValidationError> {
  throw new Error('не реализовано');
}
