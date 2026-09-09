import { describe, expect, it } from 'vitest';
import {
  KRONA_FIELD_TYPES,
  type BlockManifest,
  type PromoteRequest,
  type SettingsSchema,
} from '../src/BlockContract.js';

describe('Platform Block Contract (docs/109)', () => {
  it('реестр типов полей содержит money и не допускает дробных денежных типов по имени', () => {
    expect(KRONA_FIELD_TYPES).toContain('money');
    expect(KRONA_FIELD_TYPES).not.toContain('float');
    expect(KRONA_FIELD_TYPES).not.toContain('decimal');
  });

  it('манифест блока Коммуникация типизируется и объявляет promoteTargets в сделку и заявку', () => {
    const settings: SettingsSchema = {
      groups: [
        {
          key: 'channels',
          label: 'Каналы',
          fields: [{ key: 'default_signature', type: 'text', label: 'Подпись' }],
        },
      ],
    };

    const manifest: BlockManifest = {
      id: 'ru.krona.communication',
      name: 'Коммуникация',
      dependencies: ['ru.krona.core', 'ru.krona.contacts'],
      optionalDependencies: ['ru.krona.crm', 'ru.krona.helpdesk'],
      permissions: ['communication:read', 'communication:write'],
      entities: ['Channel', 'Thread', 'Message'],
      configurableEntities: ['Thread', 'Message'],
      settingsSchema: settings,
      promoteTargets: [
        { target: 'crm.Deal', label: 'Перевести в сделку', command: 'crm.createDeal' },
        { target: 'helpdesk.Ticket', label: 'В Help Desk', command: 'helpdesk.createTicket' },
      ],
    };

    expect(manifest.promoteTargets?.map((t) => t.target)).toEqual(['crm.Deal', 'helpdesk.Ticket']);
  });

  it('запрос перевода несёт источник, цель и ключ идемпотентности', () => {
    const request: PromoteRequest = {
      sourceType: 'communication.Message',
      sourceId: 'msg-1',
      target: 'crm.Deal',
      idempotencyKey: 'msg-1:crm.Deal',
    };
    expect(request.target).toBe('crm.Deal');
  });
});
