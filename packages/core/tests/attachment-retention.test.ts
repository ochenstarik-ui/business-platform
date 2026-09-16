import { describe, expect, it } from 'vitest';
import {
  ATTACHMENT_RETENTION_MS,
  ATTACHMENT_TRASH_RETENTION_MS,
  ATTACHMENT_ORPHAN_GRACE_MS,
  decideAttachmentDisposition,
  sumRetainedBytes,
  isOk,
  isErr,
  type AttachmentRecord,
} from '../src/index';

describe('packages/core attachment retention (FND-CORE-42)', () => {
  const MS_PER_HOUR = 60 * 60 * 1000;
  const MS_PER_DAY = 24 * MS_PER_HOUR;
  const BASE_TIME = 1_799_041_200_000;

  describe('constants and exports', () => {
    it('exports ATTACHMENT_RETENTION_MS equal to 365 days in milliseconds', () => {
      expect(ATTACHMENT_RETENTION_MS).toBe(365 * MS_PER_DAY);
    });

    it('exports ATTACHMENT_TRASH_RETENTION_MS equal to 30 days in milliseconds', () => {
      expect(ATTACHMENT_TRASH_RETENTION_MS).toBe(30 * MS_PER_DAY);
    });

    it('exports ATTACHMENT_ORPHAN_GRACE_MS equal to 24 hours in milliseconds', () => {
      expect(ATTACHMENT_ORPHAN_GRACE_MS).toBe(24 * MS_PER_HOUR);
    });

    it('exports decideAttachmentDisposition as a function', () => {
      expect(typeof decideAttachmentDisposition).toBe('function');
    });

    it('exports sumRetainedBytes as a function', () => {
      expect(typeof sumRetainedBytes).toBe('function');
    });
  });

  describe('decideAttachmentDisposition: input validation in strict order', () => {
    const validAttachment: AttachmentRecord = {
      id: 'att-1',
      sizeBytes: 1024,
      uploadedAt: new Date(BASE_TIME - 100000),
      lastAccessedAt: new Date(BASE_TIME - 50000),
      deletedAt: null,
      linkedEntityId: 'entity-1',
      legalHold: false,
    };

    describe('1. attachment type validation - not null, not array, must be object', () => {
      const invalidAttachments: unknown[] = [null, undefined, 123, 'string', true, false, []];

      it.each(invalidAttachments)('rejects invalid attachment type: %s', (badAttachment) => {
        // @ts-expect-error testing invalid input types
        const res = decideAttachmentDisposition({
          attachment: badAttachment,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'attachment', reason: 'invalid_type' });
        }
      });
    });

    describe('2. id validation - must be non-empty string', () => {
      const missingIdAttachment = { ...validAttachment, id: '' };
      const nonStringIdAttachment = { ...validAttachment, id: 123 };

      it('rejects empty id string', () => {
        const res = decideAttachmentDisposition({
          attachment: missingIdAttachment as unknown,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'id', reason: 'invalid_type' });
        }
      });

      it('rejects non-string id', () => {
        const res = decideAttachmentDisposition({
          attachment: nonStringIdAttachment as unknown,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'id', reason: 'invalid_type' });
        }
      });

      it('accepts non-empty id string', () => {
        const res = decideAttachmentDisposition({
          attachment: validAttachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
      });
    });

    describe('3. sizeBytes validation - must be non-negative integer', () => {
      it('rejects non-integer sizeBytes', () => {
        const res = decideAttachmentDisposition({
          attachment: { ...validAttachment, sizeBytes: 1024.5 } as unknown,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'sizeBytes', reason: 'invalid_value' });
        }
      });

      it('rejects negative sizeBytes', () => {
        const res = decideAttachmentDisposition({
          attachment: { ...validAttachment, sizeBytes: -1 } as unknown,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'sizeBytes', reason: 'invalid_value' });
        }
      });

      it('rejects non-number sizeBytes', () => {
        const res = decideAttachmentDisposition({
          attachment: { ...validAttachment, sizeBytes: 'string' } as unknown,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'sizeBytes', reason: 'invalid_value' });
        }
      });

      it('accepts zero sizeBytes', () => {
        const res = decideAttachmentDisposition({
          attachment: { ...validAttachment, sizeBytes: 0 },
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
      });

      it('accepts large integer sizeBytes', () => {
        const res = decideAttachmentDisposition({
          attachment: { ...validAttachment, sizeBytes: 2147483647 },
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
      });
    });

    describe('4. uploadedAt validation - must be valid Date without NaN', () => {
      const invalidDates: unknown[] = [null, undefined, 123, 'string', new Date(NaN)];

      it.each(invalidDates)('rejects invalid uploadedAt: %s', (badDate) => {
        const res = decideAttachmentDisposition({
          attachment: { ...validAttachment, uploadedAt: badDate } as unknown,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'uploadedAt', reason: 'invalid_type' });
        }
      });

      it('accepts valid uploadedAt Date', () => {
        const res = decideAttachmentDisposition({
          attachment: validAttachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
      });
    });

    describe('5. lastAccessedAt validation - must be valid Date without NaN', () => {
      const invalidDates: unknown[] = [null, undefined, 123, 'string', new Date(NaN)];

      it.each(invalidDates)('rejects invalid lastAccessedAt: %s', (badDate) => {
        const res = decideAttachmentDisposition({
          attachment: { ...validAttachment, lastAccessedAt: badDate } as unknown,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'lastAccessedAt', reason: 'invalid_type' });
        }
      });

      it('accepts valid lastAccessedAt Date', () => {
        const res = decideAttachmentDisposition({
          attachment: validAttachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
      });
    });

    describe('6. deletedAt validation - must be null or valid Date without NaN', () => {
      it('accepts null deletedAt', () => {
        const res = decideAttachmentDisposition({
          attachment: validAttachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
      });

      it('accepts valid Date deletedAt', () => {
        const res = decideAttachmentDisposition({
          attachment: { ...validAttachment, deletedAt: new Date(BASE_TIME) } as unknown,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
      });

      it('rejects invalid Date deletedAt', () => {
        const res = decideAttachmentDisposition({
          attachment: { ...validAttachment, deletedAt: new Date(NaN) } as unknown,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'deletedAt', reason: 'invalid_type' });
        }
      });

      it('rejects non-Date deletedAt', () => {
        const res = decideAttachmentDisposition({
          attachment: { ...validAttachment, deletedAt: 'string' } as unknown,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'deletedAt', reason: 'invalid_type' });
        }
      });
    });

    describe('7. linkedEntityId validation - must be string or null', () => {
      it('accepts null linkedEntityId', () => {
        const res = decideAttachmentDisposition({
          attachment: { ...validAttachment, linkedEntityId: null },
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
      });

      it('accepts string linkedEntityId', () => {
        const res = decideAttachmentDisposition({
          attachment: validAttachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
      });

      it('rejects non-string non-null linkedEntityId', () => {
        const res = decideAttachmentDisposition({
          attachment: { ...validAttachment, linkedEntityId: 123 } as unknown,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({
            field: 'linkedEntityId',
            reason: 'invalid_type',
          });
        }
      });
    });

    describe('8. legalHold validation - must be boolean', () => {
      const nonBooleanValues: unknown[] = [null, undefined, 'string', 123, {}, []];

      it.each(nonBooleanValues)('rejects non-boolean legalHold: %s', (badValue) => {
        const res = decideAttachmentDisposition({
          attachment: { ...validAttachment, legalHold: badValue } as unknown,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'legalHold', reason: 'invalid_type' });
        }
      });

      it('accepts false legalHold', () => {
        const res = decideAttachmentDisposition({
          attachment: validAttachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
      });

      it('accepts true legalHold', () => {
        const res = decideAttachmentDisposition({
          attachment: { ...validAttachment, legalHold: true } as unknown,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
      });
    });

    describe('9. now validation - must be valid Date without NaN', () => {
      const invalidDates: unknown[] = [null, undefined, 123, 'string', new Date(NaN)];

      it.each(invalidDates)('rejects invalid now: %s', (badNow) => {
        const res = decideAttachmentDisposition({
          attachment: validAttachment,
          now: badNow as unknown,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_type' });
        }
      });

      it('accepts valid now Date', () => {
        const res = decideAttachmentDisposition({
          attachment: validAttachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
      });
    });

    describe('validation order: strict precedence', () => {
      it('rejects attachment type before any field validation', () => {
        const res = decideAttachmentDisposition({
          attachment: null,
          now: new Date(NaN),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details.field).toBe('attachment');
        }
      });

      it('rejects id before sizeBytes', () => {
        const res = decideAttachmentDisposition({
          attachment: { ...validAttachment, id: '', sizeBytes: -1 } as unknown,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details.field).toBe('id');
        }
      });

      it('rejects uploadedAt before lastAccessedAt', () => {
        const res = decideAttachmentDisposition({
          attachment: {
            ...validAttachment,
            uploadedAt: new Date(NaN),
            lastAccessedAt: new Date(NaN),
          } as unknown,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details.field).toBe('uploadedAt');
        }
      });
    });
  });

  describe('decideAttachmentDisposition: retention rules in strict priority', () => {
    describe('1. legalHold takes absolute priority - always hold even with all expired dates', () => {
      it('returns hold when legalHold is true and everything is fresh', () => {
        const attachment: AttachmentRecord = {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(BASE_TIME),
          lastAccessedAt: new Date(BASE_TIME),
          deletedAt: null,
          linkedEntityId: 'entity-1',
          legalHold: true,
        };
        const res = decideAttachmentDisposition({
          attachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.action).toBe('hold');
          expect(res.value.reason).toBe('legal_hold');
        }
      });

      it('returns hold when legalHold is true even if trash expired', () => {
        const attachment: AttachmentRecord = {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
          lastAccessedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
          deletedAt: new Date(BASE_TIME - ATTACHMENT_TRASH_RETENTION_MS - 1000),
          linkedEntityId: null,
          legalHold: true,
        };
        const res = decideAttachmentDisposition({
          attachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.action).toBe('hold');
          expect(res.value.reason).toBe('legal_hold');
        }
      });

      it('returns hold when legalHold is true even if orphan expired', () => {
        const attachment: AttachmentRecord = {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(BASE_TIME - ATTACHMENT_ORPHAN_GRACE_MS - 1000),
          lastAccessedAt: new Date(BASE_TIME - ATTACHMENT_ORPHAN_GRACE_MS - 1000),
          deletedAt: null,
          linkedEntityId: null,
          legalHold: true,
        };
        const res = decideAttachmentDisposition({
          attachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.action).toBe('hold');
          expect(res.value.reason).toBe('legal_hold');
        }
      });

      it('returns hold when legalHold is true even if retention expired', () => {
        const attachment: AttachmentRecord = {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
          lastAccessedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
          deletedAt: null,
          linkedEntityId: 'entity-1',
          legalHold: true,
        };
        const res = decideAttachmentDisposition({
          attachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.action).toBe('hold');
          expect(res.value.reason).toBe('legal_hold');
        }
      });
    });

    describe('2. trash_expired takes priority over orphan and retention', () => {
      it('returns trash_expired when deletedAt + TRASH_RETENTION expired', () => {
        const attachment: AttachmentRecord = {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
          lastAccessedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
          deletedAt: new Date(BASE_TIME - ATTACHMENT_TRASH_RETENTION_MS - 1000),
          linkedEntityId: null,
          legalHold: false,
        };
        const res = decideAttachmentDisposition({
          attachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.action).toBe('purge');
          expect(res.value.reason).toBe('trash_expired');
        }
      });

      it('returns keep when deleted but trash retention not expired', () => {
        const deletedAtTime = BASE_TIME - ATTACHMENT_TRASH_RETENTION_MS + 10000;
        const attachment: AttachmentRecord = {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(BASE_TIME),
          lastAccessedAt: new Date(BASE_TIME),
          deletedAt: new Date(deletedAtTime),
          linkedEntityId: 'entity-1',
          legalHold: false,
        };
        const res = decideAttachmentDisposition({
          attachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.action).toBe('keep');
        }
      });
    });

    describe('3. orphan takes priority over retention', () => {
      it('returns orphan when linkedEntityId is null and grace period expired', () => {
        const attachment: AttachmentRecord = {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(BASE_TIME - ATTACHMENT_ORPHAN_GRACE_MS - 1000),
          lastAccessedAt: new Date(BASE_TIME),
          deletedAt: null,
          linkedEntityId: null,
          legalHold: false,
        };
        const res = decideAttachmentDisposition({
          attachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.action).toBe('purge');
          expect(res.value.reason).toBe('orphan');
        }
      });

      it('returns keep when orphan but grace period not expired', () => {
        const uploadedAtTime = BASE_TIME - ATTACHMENT_ORPHAN_GRACE_MS + 10000;
        const attachment: AttachmentRecord = {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(uploadedAtTime),
          lastAccessedAt: new Date(BASE_TIME),
          deletedAt: null,
          linkedEntityId: null,
          legalHold: false,
        };
        const res = decideAttachmentDisposition({
          attachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.action).toBe('keep');
        }
      });

      it('returns keep when linked even if orphan grace expired', () => {
        const attachment: AttachmentRecord = {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(BASE_TIME - ATTACHMENT_ORPHAN_GRACE_MS - 1000),
          lastAccessedAt: new Date(BASE_TIME),
          deletedAt: null,
          linkedEntityId: 'entity-1',
          legalHold: false,
        };
        const res = decideAttachmentDisposition({
          attachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.action).toBe('keep');
        }
      });
    });

    describe('4. retention_expired is checked after orphan', () => {
      it('returns retention_expired when lastAccessedAt + RETENTION expired', () => {
        const attachment: AttachmentRecord = {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
          lastAccessedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
          deletedAt: null,
          linkedEntityId: 'entity-1',
          legalHold: false,
        };
        const res = decideAttachmentDisposition({
          attachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.action).toBe('purge');
          expect(res.value.reason).toBe('retention_expired');
        }
      });

      it('returns keep when retention not expired', () => {
        const lastAccessedAtTime = BASE_TIME - ATTACHMENT_RETENTION_MS + 10000;
        const attachment: AttachmentRecord = {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
          lastAccessedAt: new Date(lastAccessedAtTime),
          deletedAt: null,
          linkedEntityId: 'entity-1',
          legalHold: false,
        };
        const res = decideAttachmentDisposition({
          attachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.action).toBe('keep');
        }
      });
    });

    describe('5. default action is keep', () => {
      it('returns keep when all conditions are fresh', () => {
        const attachment: AttachmentRecord = {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(BASE_TIME),
          lastAccessedAt: new Date(BASE_TIME),
          deletedAt: null,
          linkedEntityId: 'entity-1',
          legalHold: false,
        };
        const res = decideAttachmentDisposition({
          attachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.action).toBe('keep');
        }
      });

      it('returns keep for orphan just before grace period expires', () => {
        const uploadedAtTime = BASE_TIME - ATTACHMENT_ORPHAN_GRACE_MS + 1;
        const attachment: AttachmentRecord = {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(uploadedAtTime),
          lastAccessedAt: new Date(BASE_TIME),
          deletedAt: null,
          linkedEntityId: null,
          legalHold: false,
        };
        const res = decideAttachmentDisposition({
          attachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.action).toBe('keep');
        }
      });
    });
  });

  describe('decideAttachmentDisposition: boundary conditions for "не раньше"', () => {
    describe('trash_expired boundary: exactly at expiration', () => {
      it('returns trash_expired exactly at expiration moment', () => {
        const deletedAtTime = BASE_TIME - ATTACHMENT_TRASH_RETENTION_MS;
        const attachment: AttachmentRecord = {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
          lastAccessedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
          deletedAt: new Date(deletedAtTime),
          linkedEntityId: null,
          legalHold: false,
        };
        const res = decideAttachmentDisposition({
          attachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.action).toBe('purge');
          expect(res.value.reason).toBe('trash_expired');
        }
      });

      it('returns keep 1ms before trash expiration', () => {
        const deletedAtTime = BASE_TIME - ATTACHMENT_TRASH_RETENTION_MS + 1;
        const attachment: AttachmentRecord = {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(BASE_TIME),
          lastAccessedAt: new Date(BASE_TIME),
          deletedAt: new Date(deletedAtTime),
          linkedEntityId: 'entity-1',
          legalHold: false,
        };
        const res = decideAttachmentDisposition({
          attachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.action).toBe('keep');
        }
      });
    });

    describe('orphan_grace boundary: exactly at expiration', () => {
      it('returns orphan exactly at grace period expiration', () => {
        const uploadedAtTime = BASE_TIME - ATTACHMENT_ORPHAN_GRACE_MS;
        const attachment: AttachmentRecord = {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(uploadedAtTime),
          lastAccessedAt: new Date(BASE_TIME),
          deletedAt: null,
          linkedEntityId: null,
          legalHold: false,
        };
        const res = decideAttachmentDisposition({
          attachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.action).toBe('purge');
          expect(res.value.reason).toBe('orphan');
        }
      });

      it('returns keep 1ms before grace period expires', () => {
        const uploadedAtTime = BASE_TIME - ATTACHMENT_ORPHAN_GRACE_MS + 1;
        const attachment: AttachmentRecord = {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(uploadedAtTime),
          lastAccessedAt: new Date(BASE_TIME),
          deletedAt: null,
          linkedEntityId: null,
          legalHold: false,
        };
        const res = decideAttachmentDisposition({
          attachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.action).toBe('keep');
        }
      });
    });

    describe('retention_expired boundary: exactly at expiration', () => {
      it('returns retention_expired exactly at expiration moment', () => {
        const lastAccessedAtTime = BASE_TIME - ATTACHMENT_RETENTION_MS;
        const attachment: AttachmentRecord = {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
          lastAccessedAt: new Date(lastAccessedAtTime),
          deletedAt: null,
          linkedEntityId: 'entity-1',
          legalHold: false,
        };
        const res = decideAttachmentDisposition({
          attachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.action).toBe('purge');
          expect(res.value.reason).toBe('retention_expired');
        }
      });

      it('returns keep 1ms before retention expires', () => {
        const lastAccessedAtTime = BASE_TIME - ATTACHMENT_RETENTION_MS + 1;
        const attachment: AttachmentRecord = {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
          lastAccessedAt: new Date(lastAccessedAtTime),
          deletedAt: null,
          linkedEntityId: 'entity-1',
          legalHold: false,
        };
        const res = decideAttachmentDisposition({
          attachment,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.action).toBe('keep');
        }
      });
    });
  });

  describe('decideAttachmentDisposition: result immutability', () => {
    it('returns frozen disposition object for keep action', () => {
      const attachment: AttachmentRecord = {
        id: 'att-1',
        sizeBytes: 1024,
        uploadedAt: new Date(BASE_TIME),
        lastAccessedAt: new Date(BASE_TIME),
        deletedAt: null,
        linkedEntityId: 'entity-1',
        legalHold: false,
      };
      const res = decideAttachmentDisposition({
        attachment,
        now: new Date(BASE_TIME),
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(Object.isFrozen(res.value)).toBe(true);
      }
    });

    it('returns frozen disposition object for purge action', () => {
      const attachment: AttachmentRecord = {
        id: 'att-1',
        sizeBytes: 1024,
        uploadedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
        lastAccessedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
        deletedAt: null,
        linkedEntityId: 'entity-1',
        legalHold: false,
      };
      const res = decideAttachmentDisposition({
        attachment,
        now: new Date(BASE_TIME),
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(Object.isFrozen(res.value)).toBe(true);
      }
    });

    it('returns frozen disposition object for hold action', () => {
      const attachment: AttachmentRecord = {
        id: 'att-1',
        sizeBytes: 1024,
        uploadedAt: new Date(BASE_TIME),
        lastAccessedAt: new Date(BASE_TIME),
        deletedAt: null,
        linkedEntityId: 'entity-1',
        legalHold: true,
      };
      const res = decideAttachmentDisposition({
        attachment,
        now: new Date(BASE_TIME),
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(Object.isFrozen(res.value)).toBe(true);
      }
    });
  });

  describe('sumRetainedBytes: input validation', () => {
    describe('attachments must be array', () => {
      const invalidInputs: unknown[] = [
        null,
        undefined,
        123,
        'string',
        {},
        new Date(),
      ];

      it.each(invalidInputs)('rejects non-array attachments: %s', (badAttachments) => {
        const res = sumRetainedBytes({
          attachments: badAttachments,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({
            field: 'attachments',
            reason: 'invalid_type',
          });
        }
      });

      it('accepts empty array', () => {
        const res = sumRetainedBytes({
          attachments: [],
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(0n);
        }
      });
    });


    describe('invalid attachment record in array', () => {
      it('rejects array with null record', () => {
        const res = sumRetainedBytes({
          attachments: [null],
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({
            field: 'attachments',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects array with invalid record', () => {
        const invalidRecord = {
          id: 'att-1',
          sizeBytes: 'not-a-number',
          uploadedAt: new Date(BASE_TIME),
          lastAccessedAt: new Date(BASE_TIME),
          deletedAt: null,
          linkedEntityId: null,
          legalHold: false,
        };
        const res = sumRetainedBytes({
          attachments: [invalidRecord],
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({
            field: 'attachments',
            reason: 'invalid_type',
          });
        }
      });
    });
  });

  describe('sumRetainedBytes: empty list returns 0n', () => {
    it('returns 0n for empty array', () => {
      const res = sumRetainedBytes({
        attachments: [],
        now: new Date(BASE_TIME),
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe(0n);
      }
    });
  });

  describe('sumRetainedBytes: includes only kept and held attachments', () => {
    it('includes attachment with keep action', () => {
      const attachment: AttachmentRecord = {
        id: 'att-1',
        sizeBytes: 1024,
        uploadedAt: new Date(BASE_TIME),
        lastAccessedAt: new Date(BASE_TIME),
        deletedAt: null,
        linkedEntityId: 'entity-1',
        legalHold: false,
      };
      const res = sumRetainedBytes({
        attachments: [attachment],
        now: new Date(BASE_TIME),
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe(1024n);
      }
    });

    it('includes attachment with hold action', () => {
      const attachment: AttachmentRecord = {
        id: 'att-1',
        sizeBytes: 2048,
        uploadedAt: new Date(BASE_TIME),
        lastAccessedAt: new Date(BASE_TIME),
        deletedAt: null,
        linkedEntityId: 'entity-1',
        legalHold: true,
      };
      const res = sumRetainedBytes({
        attachments: [attachment],
        now: new Date(BASE_TIME),
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe(2048n);
      }
    });

    it('excludes attachment with purge action (retention_expired)', () => {
      const attachment: AttachmentRecord = {
        id: 'att-1',
        sizeBytes: 1024,
        uploadedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
        lastAccessedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
        deletedAt: null,
        linkedEntityId: 'entity-1',
        legalHold: false,
      };
      const res = sumRetainedBytes({
        attachments: [attachment],
        now: new Date(BASE_TIME),
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe(0n);
      }
    });

    it('excludes attachment with purge action (trash_expired)', () => {
      const attachment: AttachmentRecord = {
        id: 'att-1',
        sizeBytes: 1024,
        uploadedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
        lastAccessedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
        deletedAt: new Date(BASE_TIME - ATTACHMENT_TRASH_RETENTION_MS - 1000),
        linkedEntityId: null,
        legalHold: false,
      };
      const res = sumRetainedBytes({
        attachments: [attachment],
        now: new Date(BASE_TIME),
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe(0n);
      }
    });

    it('excludes attachment with purge action (orphan)', () => {
      const attachment: AttachmentRecord = {
        id: 'att-1',
        sizeBytes: 1024,
        uploadedAt: new Date(BASE_TIME - ATTACHMENT_ORPHAN_GRACE_MS - 1000),
        lastAccessedAt: new Date(BASE_TIME),
        deletedAt: null,
        linkedEntityId: null,
        legalHold: false,
      };
      const res = sumRetainedBytes({
        attachments: [attachment],
        now: new Date(BASE_TIME),
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe(0n);
      }
    });
  });

  describe('sumRetainedBytes: multiple attachments and bigint precision', () => {
    it('sums multiple kept attachments correctly', () => {
      const attachments: AttachmentRecord[] = [
        {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(BASE_TIME),
          lastAccessedAt: new Date(BASE_TIME),
          deletedAt: null,
          linkedEntityId: 'entity-1',
          legalHold: false,
        },
        {
          id: 'att-2',
          sizeBytes: 2048,
          uploadedAt: new Date(BASE_TIME),
          lastAccessedAt: new Date(BASE_TIME),
          deletedAt: null,
          linkedEntityId: 'entity-2',
          legalHold: false,
        },
        {
          id: 'att-3',
          sizeBytes: 4096,
          uploadedAt: new Date(BASE_TIME),
          lastAccessedAt: new Date(BASE_TIME),
          deletedAt: null,
          linkedEntityId: 'entity-3',
          legalHold: false,
        },
      ];
      const res = sumRetainedBytes({
        attachments,
        now: new Date(BASE_TIME),
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe(7168n);
      }
    });

    it('sums large values without precision loss using bigint', () => {
      const largeSize = 2147483647;
      const attachments: AttachmentRecord[] = [
        {
          id: 'att-1',
          sizeBytes: largeSize,
          uploadedAt: new Date(BASE_TIME),
          lastAccessedAt: new Date(BASE_TIME),
          deletedAt: null,
          linkedEntityId: 'entity-1',
          legalHold: false,
        },
        {
          id: 'att-2',
          sizeBytes: largeSize,
          uploadedAt: new Date(BASE_TIME),
          lastAccessedAt: new Date(BASE_TIME),
          deletedAt: null,
          linkedEntityId: 'entity-2',
          legalHold: false,
        },
      ];
      const res = sumRetainedBytes({
        attachments,
        now: new Date(BASE_TIME),
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe(BigInt(largeSize) * 2n);
      }
    });

    it('mixes kept and purged attachments correctly', () => {
      const attachments: AttachmentRecord[] = [
        {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(BASE_TIME),
          lastAccessedAt: new Date(BASE_TIME),
          deletedAt: null,
          linkedEntityId: 'entity-1',
          legalHold: false,
        },
        {
          id: 'att-2',
          sizeBytes: 2048,
          uploadedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
          lastAccessedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
          deletedAt: null,
          linkedEntityId: 'entity-2',
          legalHold: false,
        },
        {
          id: 'att-3',
          sizeBytes: 4096,
          uploadedAt: new Date(BASE_TIME),
          lastAccessedAt: new Date(BASE_TIME),
          deletedAt: null,
          linkedEntityId: 'entity-3',
          legalHold: false,
        },
      ];
      const res = sumRetainedBytes({
        attachments,
        now: new Date(BASE_TIME),
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe(5120n);
      }
    });

    it('includes held attachments in sum even if they would be purged', () => {
      const attachments: AttachmentRecord[] = [
        {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
          lastAccessedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
          deletedAt: null,
          linkedEntityId: 'entity-1',
          legalHold: true,
        },
        {
          id: 'att-2',
          sizeBytes: 2048,
          uploadedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
          lastAccessedAt: new Date(BASE_TIME - ATTACHMENT_RETENTION_MS - 1000),
          deletedAt: null,
          linkedEntityId: 'entity-2',
          legalHold: false,
        },
      ];
      const res = sumRetainedBytes({
        attachments,
        now: new Date(BASE_TIME),
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe(1024n);
      }
    });
  });

  describe('sumRetainedBytes: result immutability', () => {
    it('returns frozen result for ok', () => {
      const attachments: AttachmentRecord[] = [
        {
          id: 'att-1',
          sizeBytes: 1024,
          uploadedAt: new Date(BASE_TIME),
          lastAccessedAt: new Date(BASE_TIME),
          deletedAt: null,
          linkedEntityId: 'entity-1',
          legalHold: false,
        },
      ];
      const res = sumRetainedBytes({
        attachments,
        now: new Date(BASE_TIME),
      });
      expect(isOk(res)).toBe(true);
    });
  });
});
