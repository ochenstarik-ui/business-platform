/**
 * Tenant domain change planning and validation rules.
 * FND-CORE-33
 */

import { ValidationError } from './errors.js';
import { err, isErr, ok, type Result } from './result.js';
import { normalizeTenantDomain } from './tenant-domain.js';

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
  // 1. current не массив, пуст или в нём нет ровно одной записи с kind: 'primary'
  if (
    !input ||
    typeof input !== 'object' ||
    !Array.isArray(input.current) ||
    input.current.length === 0
  ) {
    return err(new ValidationError({ field: 'current', reason: 'invalid_value' }));
  }

  let primaryCount = 0;
  for (const item of input.current) {
    if (
      !item ||
      typeof item !== 'object' ||
      typeof item.domain !== 'string' ||
      (item.kind !== 'primary' && item.kind !== 'custom')
    ) {
      return err(new ValidationError({ field: 'current', reason: 'invalid_value' }));
    }
    if (item.kind === 'primary') {
      primaryCount++;
    }
  }

  if (primaryCount !== 1) {
    return err(new ValidationError({ field: 'current', reason: 'invalid_value' }));
  }

  // 2. plan не 'free' и не 'max'
  if (input.plan !== 'free' && input.plan !== 'max') {
    return err(new ValidationError({ field: 'plan', reason: 'invalid_value' }));
  }

  // 3. plan === 'free'
  if (input.plan === 'free') {
    return err(new ValidationError({ field: 'plan', reason: 'not_allowed' }));
  }

  // 4. requested проходит normalizeTenantDomain (FND-CORE-22) — её отказ возвращается как есть
  const normResult = normalizeTenantDomain(input.requested);
  if (isErr(normResult)) {
    return normResult;
  }
  const normalized = normResult.value;

  // 5. Нормализованный requested уже есть среди current
  const alreadyBound = input.current.some(
    (record) => record.domain.trim().toLowerCase() === normalized,
  );
  if (alreadyBound) {
    return err(new ValidationError({ field: 'requested', reason: 'already_bound' }));
  }

  // 6. Успех: primary — нормализованный requested; retained — все адреса из current в том же порядке
  const retained = Object.freeze(input.current.map((record) => record.domain));
  const change: TenantDomainChange = Object.freeze({
    primary: normalized,
    retained,
  });

  return ok(change);
}
