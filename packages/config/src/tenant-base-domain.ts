/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError } from '@krona/core';

export const TENANT_BASE_DOMAIN_ENV = 'TENANT_BASE_DOMAIN';
export const TENANT_BASE_DOMAIN_MAX_LENGTH = 189;

export function parseTenantBaseDomain(_value: unknown): Result<string, ValidationError> {
  throw new Error('не реализовано');
}

export function readTenantBaseDomain(
  _env: Readonly<Record<string, string | undefined>>,
): Result<string, ValidationError> {
  throw new Error('не реализовано');
}

export function buildTenantHost(_label: string, _baseDomain: string): Result<string, ValidationError> {
  throw new Error('не реализовано');
}

export function parseTenantHost(_host: unknown, _baseDomain: string): Result<string, ValidationError> {
  throw new Error('не реализовано');
}
