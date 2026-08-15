import type { Contact } from '../domain/contact.js';
import type { RequestContext, UlidString } from '@business-platform/core';

export class CrmService {
  findContactById(ctx: RequestContext, id: UlidString): Contact | null {
    return {
      id,
      tenantId: ctx.tenantId,
      firstName: 'Иван',
      lastName: 'Иванов',
      email: 'ivan@example.com',
    };
  }
}
