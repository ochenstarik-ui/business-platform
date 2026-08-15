import type { UlidString } from '@business-platform/core';

export interface Contact {
  readonly id: UlidString;
  readonly tenantId: UlidString;
  readonly firstName: string;
  readonly lastName?: string | undefined;
  readonly email?: string | undefined;
  readonly phone?: string | undefined;
}
