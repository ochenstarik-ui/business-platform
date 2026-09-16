/**
 * Tenant domain change planning and validation rules.
 * FND-CORE-33
 */

import { ValidationError } from './errors.js';
import { type Result } from './result.js';

export type TenantDomainKind = 'primary' | 'custom';

export type TenantDomainRecord = Readonly<{
  domain: string;
  kind: TenantDomainKind;
}>;

export type TenantPlan = 'free' | 'max';

export type TenantDomainChange = Readonly<{
  /** Новый главный адрес организации. */
  primary: string;
  /** Адреса, которые остаются закреплёнными и продолжают вести в организацию. */
  retained: readonly string[];
}>;

/**
 * Plans a tenant domain change according to FND-CORE-33.
 * Функция ничего не пишет и не проверяет занятость адреса другой организацией: это делает вызывающий в той же транзакции, где уникальный индекс базы скажет правду.
 */
export function planTenantDomainChange(input: {
  readonly current: readonly TenantDomainRecord[];
  readonly requested: unknown;
  readonly plan: unknown;
}): Result<TenantDomainChange, ValidationError> {
  void input;
  throw new Error('не реализовано');
}
