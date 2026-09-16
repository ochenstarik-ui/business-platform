import { describe, it, expect } from 'vitest';
import {
  MEMBERSHIP_EVENT_TYPES,
  ORGANIZATION_ROLES,
  buildMembershipEvent,
  isMembershipEvent,
  describeMembershipEvent,
  maskLoginEmail,
  readDomainEvent,
  ValidationError,
  generateUlid,
  nowUtc,
  isOk,
  isErr,
} from '../src/index';

type EventKind = keyof typeof MEMBERSHIP_EVENT_TYPES;

function createValidInput(
  kind: EventKind,
  payloadOverrides: Record<string, unknown> = {},
  inputOverrides: Record<string, unknown> = {},
) {
  const tenantId = generateUlid();
  const actorId = generateUlid();
  const eventId = generateUlid();
  const occurredAt = nowUtc();
  const requestId = 'req_test_membership_events_1';

  let defaultPayload: Record<string, unknown>;
  switch (kind) {
    case 'invited':
      defaultPayload = {
        email: 'member.invitation@company.com',
        role: 'member',
        invitedBy: generateUlid(),
      };
      break;
    case 'accepted':
      defaultPayload = {
        userId: generateUlid(),
        role: 'member',
        inviteId: generateUlid(),
      };
      break;
    case 'left':
      defaultPayload = {
        userId: generateUlid(),
        previousRole: 'admin',
      };
      break;
    case 'removed':
      defaultPayload = {
        userId: generateUlid(),
        previousRole: 'member',
        removedBy: generateUlid(),
        cause: 'removed_by_admin',
      };
      break;
    case 'ownershipTransferred':
      defaultPayload = {
        fromUserId: generateUlid(),
        toUserId: generateUlid(),
      };
      break;
    case 'roleChanged':
      defaultPayload = {
        userId: generateUlid(),
        fromRole: 'member',
        toRole: 'admin',
      };
      break;
  }

  return {
    kind,
    payload: { ...defaultPayload, ...payloadOverrides },
    tenantId,
    actorId,
    eventId,
    occurredAt,
    requestId,
    ...inputOverrides,
  };
}

describe('FND-CORE-45 membership events', () => {
  describe('MEMBERSHIP_EVENT_TYPES constant', () => {
    it('is exported as an object and is deeply frozen', () => {
      expect(typeof MEMBERSHIP_EVENT_TYPES).toBe('object');
      expect(MEMBERSHIP_EVENT_TYPES).not.toBeNull();
      expect(Object.isFrozen(MEMBERSHIP_EVENT_TYPES)).toBe(true);
    });

    it('contains exactly six expected event kinds and values', () => {
      expect(MEMBERSHIP_EVENT_TYPES).toEqual({
        invited: 'membership.invited',
        accepted: 'membership.accepted',
        left: 'membership.left',
        removed: 'membership.removed',
        ownershipTransferred: 'membership.ownership_transferred',
        roleChanged: 'membership.role_changed',
      });
    });

    it('has keys matching all six event kinds', () => {
      const keys = Object.keys(MEMBERSHIP_EVENT_TYPES).sort();
      expect(keys).toEqual([
        'accepted',
        'invited',
        'left',
        'ownershipTransferred',
        'removed',
        'roleChanged',
      ]);
    });
  });

  describe('buildMembershipEvent - Step 1: kind validation', () => {
    const invalidKinds: unknown[] = [
      '',
      '   ',
      'unknown',
      'membership.invited',
      'invite',
      'member.accepted',
      'ownership_transferred',
      'role_changed',
      null,
      undefined,
      123,
      true,
      false,
      [],
      {},
      Symbol('invited'),
    ];

    it.each(invalidKinds)('rejects invalid kind %s with field kind and reason invalid_value', (kind) => {
      const input = {
        kind,
        payload: { email: 'test@example.com', role: 'member', invitedBy: generateUlid() },
        tenantId: generateUlid(),
        actorId: generateUlid(),
        eventId: generateUlid(),
        occurredAt: nowUtc(),
        requestId: 'req_1',
      };

      const res = buildMembershipEvent(input);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'kind',
          reason: 'invalid_value',
        });
      }
    });

    it('prioritizes invalid kind over invalid payload type or payload value', () => {
      const input = {
        kind: 'not_a_real_kind',
        payload: null, // invalid payload type
        tenantId: generateUlid(),
        actorId: generateUlid(),
        eventId: generateUlid(),
        occurredAt: nowUtc(),
        requestId: 'req_1',
      };

      const res = buildMembershipEvent(input);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error.details).toEqual({
          field: 'kind',
          reason: 'invalid_value',
        });
      }
    });
  });

  describe('buildMembershipEvent - Step 2: payload type validation', () => {
    const nonObjectPayloads: unknown[] = [
      null,
      undefined,
      123,
      0,
      'hello',
      '',
      true,
      false,
      [],
      [1, 2, 3],
      ['payload'],
      () => ({}),
      Symbol('payload'),
    ];

    it.each(nonObjectPayloads)(
      'rejects non-object or array payload %s with field payload and reason invalid_type',
      (payload) => {
        const input = {
          kind: 'invited',
          payload,
          tenantId: generateUlid(),
          actorId: generateUlid(),
          eventId: generateUlid(),
          occurredAt: nowUtc(),
          requestId: 'req_1',
        };

        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'payload',
            reason: 'invalid_type',
          });
        }
      },
    );

    it('prioritizes payload invalid_type over missing fields', () => {
      const input = {
        kind: 'accepted',
        payload: [], // array is not a record object
        tenantId: generateUlid(),
        actorId: generateUlid(),
        eventId: generateUlid(),
        occurredAt: nowUtc(),
        requestId: 'req_1',
      };

      const res = buildMembershipEvent(input);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error.details).toEqual({
          field: 'payload',
          reason: 'invalid_type',
        });
      }
    });
  });

  describe('buildMembershipEvent - Step 3: missing required fields and extra fields', () => {
    describe('rejects empty payload object for all six kinds', () => {
      const kinds: EventKind[] = [
        'invited',
        'accepted',
        'left',
        'removed',
        'ownershipTransferred',
        'roleChanged',
      ];

      it.each(kinds)('kind %s rejects empty payload {} with payload/invalid_value', (kind) => {
        const input = createValidInput(kind, {}, { payload: {} });
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({
            field: 'payload',
            reason: 'invalid_value',
          });
        }
      });
    });

    describe('missing required fields for kind "invited"', () => {
      it('rejects payload missing email', () => {
        const input = createValidInput('invited', { email: undefined });
        delete (input.payload as Record<string, unknown>).email;
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it('rejects payload missing role', () => {
        const input = createValidInput('invited', { role: undefined });
        delete (input.payload as Record<string, unknown>).role;
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it('rejects payload missing invitedBy', () => {
        const input = createValidInput('invited', { invitedBy: undefined });
        delete (input.payload as Record<string, unknown>).invitedBy;
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });
    });

    describe('missing required fields for kind "accepted"', () => {
      it('rejects payload missing userId', () => {
        const input = createValidInput('accepted');
        delete (input.payload as Record<string, unknown>).userId;
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it('rejects payload missing role', () => {
        const input = createValidInput('accepted');
        delete (input.payload as Record<string, unknown>).role;
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it('rejects payload missing inviteId', () => {
        const input = createValidInput('accepted');
        delete (input.payload as Record<string, unknown>).inviteId;
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });
    });

    describe('missing required fields for kind "left"', () => {
      it('rejects payload missing userId', () => {
        const input = createValidInput('left');
        delete (input.payload as Record<string, unknown>).userId;
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it('rejects payload missing previousRole', () => {
        const input = createValidInput('left');
        delete (input.payload as Record<string, unknown>).previousRole;
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });
    });

    describe('missing required fields for kind "removed"', () => {
      it('rejects payload missing userId', () => {
        const input = createValidInput('removed');
        delete (input.payload as Record<string, unknown>).userId;
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it('rejects payload missing previousRole', () => {
        const input = createValidInput('removed');
        delete (input.payload as Record<string, unknown>).previousRole;
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it('rejects payload missing removedBy', () => {
        const input = createValidInput('removed');
        delete (input.payload as Record<string, unknown>).removedBy;
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it('rejects payload missing cause', () => {
        const input = createValidInput('removed');
        delete (input.payload as Record<string, unknown>).cause;
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });
    });

    describe('missing required fields for kind "ownershipTransferred"', () => {
      it('rejects payload missing fromUserId', () => {
        const input = createValidInput('ownershipTransferred');
        delete (input.payload as Record<string, unknown>).fromUserId;
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it('rejects payload missing toUserId', () => {
        const input = createValidInput('ownershipTransferred');
        delete (input.payload as Record<string, unknown>).toUserId;
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });
    });

    describe('missing required fields for kind "roleChanged"', () => {
      it('rejects payload missing userId', () => {
        const input = createValidInput('roleChanged');
        delete (input.payload as Record<string, unknown>).userId;
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it('rejects payload missing fromRole', () => {
        const input = createValidInput('roleChanged');
        delete (input.payload as Record<string, unknown>).fromRole;
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it('rejects payload missing toRole', () => {
        const input = createValidInput('roleChanged');
        delete (input.payload as Record<string, unknown>).toRole;
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });
    });

    describe('extra fields are forbidden across all six kinds (mutation check)', () => {
      const kinds: EventKind[] = [
        'invited',
        'accepted',
        'left',
        'removed',
        'ownershipTransferred',
        'roleChanged',
      ];

      it.each(kinds)(
        'kind %s rejects payload with extra field with field payload and reason invalid_value',
        (kind) => {
          const input = createValidInput(kind, { extraField: 'not_allowed' });
          const res = buildMembershipEvent(input);
          expect(isErr(res)).toBe(true);
          if (isErr(res)) {
            expect(res.error.details).toEqual({
              field: 'payload',
              reason: 'invalid_value',
            });
          }
        },
      );

      it('rejects extra numeric, boolean, or null properties in payload', () => {
        const input1 = createValidInput('invited', { count: 42 });
        expect(isErr(buildMembershipEvent(input1))).toBe(true);

        const input2 = createValidInput('accepted', { active: true });
        expect(isErr(buildMembershipEvent(input2))).toBe(true);

        const input3 = createValidInput('left', { reason: null });
        expect(isErr(buildMembershipEvent(input3))).toBe(true);
      });
    });
  });

  describe('buildMembershipEvent - Step 3b: payload field values validation', () => {
    const kinds: EventKind[] = [
      'invited',
      'accepted',
      'left',
      'removed',
      'ownershipTransferred',
      'roleChanged',
    ];

    describe('empty string values in payload fields are rejected with invalid_value', () => {
      it('kind "invited" rejects empty string in payload field with payload/invalid_value', () => {
        const input = createValidInput('invited', { invitedBy: '' });
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it('kind "accepted" rejects empty string in payload field with payload/invalid_value', () => {
        const input = createValidInput('accepted', { userId: '' });
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it('kind "left" rejects empty string in payload field with payload/invalid_value', () => {
        const input = createValidInput('left', { userId: '' });
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it('kind "removed" rejects empty string in payload field with payload/invalid_value', () => {
        const input = createValidInput('removed', { removedBy: '' });
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it('kind "ownershipTransferred" rejects empty string in payload field with payload/invalid_value', () => {
        const input = createValidInput('ownershipTransferred', { fromUserId: '' });
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it('kind "roleChanged" rejects empty string in payload field with payload/invalid_value', () => {
        const input = createValidInput('roleChanged', { userId: '' });
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it.each(kinds)('systematically rejects empty string for every field in kind %s', (kind) => {
        const base = createValidInput(kind);
        const keys = Object.keys(base.payload as Record<string, unknown>);
        for (const key of keys) {
          const input = createValidInput(kind, { [key]: '' });
          const res = buildMembershipEvent(input);
          expect(isErr(res), `Expected empty string for ${kind}.${key} to be rejected`).toBe(true);
          if (isErr(res)) {
            expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
          }
        }
      });
    });

    describe('non-string values in payload fields are rejected with invalid_value', () => {
      it('kind "invited" rejects number in payload field with payload/invalid_value', () => {
        const input = createValidInput('invited', { invitedBy: 123 });
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it('kind "accepted" rejects null in payload field with payload/invalid_value', () => {
        const input = createValidInput('accepted', { inviteId: null });
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it('kind "left" rejects object in payload field with payload/invalid_value', () => {
        const input = createValidInput('left', { userId: {} });
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it('kind "removed" rejects number in payload field with payload/invalid_value', () => {
        const input = createValidInput('removed', { removedBy: 456 });
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it('kind "ownershipTransferred" rejects null in payload field with payload/invalid_value', () => {
        const input = createValidInput('ownershipTransferred', { fromUserId: null });
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it('kind "roleChanged" rejects object in payload field with payload/invalid_value', () => {
        const input = createValidInput('roleChanged', { userId: {} });
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it.each(kinds)('systematically rejects non-string values across fields in kind %s', (kind) => {
        const nonStringValues = [123, null, {}, [], true, false];
        const base = createValidInput(kind);
        const keys = Object.keys(base.payload as Record<string, unknown>);
        for (let i = 0; i < keys.length; i++) {
          const key = keys[i];
          const val = nonStringValues[i % nonStringValues.length];
          const input = createValidInput(kind, { [key]: val });
          const res = buildMembershipEvent(input);
          expect(isErr(res), `Expected non-string for ${kind}.${key} to be rejected`).toBe(true);
          if (isErr(res)) {
            expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
          }
        }
      });
    });

    describe('whitespace-only strings in payload fields are rejected with invalid_value', () => {
      it('specifically rejects string of spaces "   " with field payload and reason invalid_value', () => {
        const input = createValidInput('invited', { email: '   ' });
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it.each(kinds)('rejects whitespace-only string for every field in kind %s', (kind) => {
        const base = createValidInput(kind);
        const keys = Object.keys(base.payload as Record<string, unknown>);
        for (const key of keys) {
          const input = createValidInput(kind, { [key]: '   ' });
          const res = buildMembershipEvent(input);
          expect(isErr(res), `Expected whitespace string for ${kind}.${key} to be rejected`).toBe(true);
          if (isErr(res)) {
            expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
          }
        }
      });
    });
  });

  describe('buildMembershipEvent - Step 4: role and removal cause validation', () => {
    describe('role validation (valid roles: owner, admin, member, guest)', () => {
      const validRoles = ['owner', 'admin', 'member', 'guest'] as const;
      const invalidRoles = [
        'superadmin',
        'root',
        'user',
        'moderator',
        'viewer',
        'OWNER',
        'Admin',
        'member ',
        '',
        '   ',
        123,
        null,
        undefined,
        {},
      ];

      it.each(validRoles)('accepts valid role %s in kind "invited"', (role) => {
        const input = createValidInput('invited', { role });
        const res = buildMembershipEvent(input);
        expect(isOk(res)).toBe(true);
      });

      it.each(validRoles)('accepts valid role %s in kind "accepted"', (role) => {
        const input = createValidInput('accepted', { role });
        const res = buildMembershipEvent(input);
        expect(isOk(res)).toBe(true);
      });

      it.each(validRoles)('accepts valid role %s in kind "left" (previousRole)', (role) => {
        const input = createValidInput('left', { previousRole: role });
        const res = buildMembershipEvent(input);
        expect(isOk(res)).toBe(true);
      });

      it.each(validRoles)('accepts valid role %s in kind "removed" (previousRole)', (role) => {
        const input = createValidInput('removed', { previousRole: role });
        const res = buildMembershipEvent(input);
        expect(isOk(res)).toBe(true);
      });

      it.each(validRoles)('accepts valid role transitions in kind "roleChanged"', (toRole) => {
        const input = createValidInput('roleChanged', { fromRole: 'member', toRole });
        const res = buildMembershipEvent(input);
        expect(isOk(res)).toBe(true);
      });

      it.each(invalidRoles)('rejects invalid role %s in kind "invited"', (role) => {
        const input = createValidInput('invited', { role });
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it.each(invalidRoles)('rejects invalid role %s in kind "accepted"', (role) => {
        const input = createValidInput('accepted', { role });
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it.each(invalidRoles)('rejects invalid previousRole %s in kind "left"', (role) => {
        const input = createValidInput('left', { previousRole: role });
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it.each(invalidRoles)('rejects invalid previousRole %s in kind "removed"', (role) => {
        const input = createValidInput('removed', { previousRole: role });
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it.each(invalidRoles)('rejects invalid fromRole %s in kind "roleChanged"', (fromRole) => {
        const input = createValidInput('roleChanged', { fromRole });
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });

      it.each(invalidRoles)('rejects invalid toRole %s in kind "roleChanged"', (toRole) => {
        const input = createValidInput('roleChanged', { toRole });
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });
    });

    describe('removal cause validation (valid causes: left, removed_by_admin, account_deleted)', () => {
      const validCauses = ['left', 'removed_by_admin', 'account_deleted'] as const;
      const invalidCauses = [
        'kicked',
        'banned',
        'fired',
        'quit',
        'resigned',
        'deleted',
        'removed_by_owner',
        '',
        '   ',
        123,
        null,
        undefined,
        {},
      ];

      it.each(validCauses)('accepts valid cause %s in kind "removed"', (cause) => {
        const input = createValidInput('removed', { cause });
        const res = buildMembershipEvent(input);
        expect(isOk(res)).toBe(true);
      });

      it.each(invalidCauses)('rejects invalid cause %s in kind "removed"', (cause) => {
        const input = createValidInput('removed', { cause });
        const res = buildMembershipEvent(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      });
    });
  });

  describe('buildMembershipEvent - Step 5: pass-through to createDomainEvent (mutation check)', () => {
    it('returns exact ValidationError from createDomainEvent when eventId is not a valid ULID', () => {
      const input = createValidInput('invited', {}, { eventId: 'not-a-valid-ulid' });
      const res = buildMembershipEvent(input);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'id',
          reason: 'invalid_ulid',
        });
      }
    });

    it('returns exact ValidationError when tenantId is not a valid ULID', () => {
      const input = createValidInput('invited', {}, { tenantId: 'bad_tenant' });
      const res = buildMembershipEvent(input);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'tenantId',
          reason: 'invalid_ulid',
        });
      }
    });

    it('returns exact ValidationError when actorId is not a valid ULID', () => {
      const input = createValidInput('invited', {}, { actorId: 'bad_actor' });
      const res = buildMembershipEvent(input);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'actorId',
          reason: 'invalid_ulid',
        });
      }
    });

    it('returns exact ValidationError when requestId is empty', () => {
      const input = createValidInput('invited', {}, { requestId: '   ' });
      const res = buildMembershipEvent(input);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'requestId',
          reason: 'empty',
        });
      }
    });

    it('returns exact ValidationError when occurredAt is an invalid Date', () => {
      const input = createValidInput('invited', {}, { occurredAt: new Date('invalid-date') });
      const res = buildMembershipEvent(input);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'occurredAt',
          reason: 'invalid_instant',
        });
      }
    });
  });

  describe('buildMembershipEvent - successful builds and schemaVersion 1', () => {
    const kinds: EventKind[] = [
      'invited',
      'accepted',
      'left',
      'removed',
      'ownershipTransferred',
      'roleChanged',
    ];

    it.each(kinds)('successfully builds event for kind %s', (kind) => {
      const input = createValidInput(kind);
      const res = buildMembershipEvent(input);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const event = res.value;
        expect(event.id).toBe(input.eventId);
        expect(event.type).toBe(MEMBERSHIP_EVENT_TYPES[kind]);
        expect(event.tenantId).toBe(input.tenantId);
        expect(event.actorId).toBe(input.actorId);
        expect(event.occurredAt).toEqual(input.occurredAt);
        expect(event.requestId).toBe(input.requestId);
        expect(event.schemaVersion).toBe(1);
        expect(event.payload).toEqual(input.payload);
      }
    });

    it('schemaVersion is strictly 1 and readable with readDomainEvent at schemaVersion 1', () => {
      for (const kind of kinds) {
        const input = createValidInput(kind);
        const res = buildMembershipEvent(input);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.schemaVersion).toBe(1);
          const read = readDomainEvent(res.value, 1);
          expect(isOk(read)).toBe(true);
        }
      }
    });

    it('freezes returned event and payload objects', () => {
      for (const kind of kinds) {
        const input = createValidInput(kind);
        const res = buildMembershipEvent(input);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(Object.isFrozen(res.value)).toBe(true);
          expect(Object.isFrozen(res.value.payload)).toBe(true);
        }
      }
    });
  });

  describe('isMembershipEvent', () => {
    it('returns true for all events constructed via buildMembershipEvent', () => {
      const kinds: EventKind[] = [
        'invited',
        'accepted',
        'left',
        'removed',
        'ownershipTransferred',
        'roleChanged',
      ];
      for (const kind of kinds) {
        const input = createValidInput(kind);
        const res = buildMembershipEvent(input);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(isMembershipEvent(res.value)).toBe(true);
        }
      }
    });

    it('returns true for valid domain event envelopes with any of the six membership event types', () => {
      for (const type of Object.values(MEMBERSHIP_EVENT_TYPES)) {
        const event = {
          id: generateUlid(),
          type,
          tenantId: generateUlid(),
          actorId: generateUlid(),
          occurredAt: nowUtc(),
          requestId: 'req_1',
          schemaVersion: 1,
          payload: {},
        };
        expect(isMembershipEvent(event)).toBe(true);
      }
    });

    it('returns false for events with unknown or unrelated event types', () => {
      const unrelatedTypes = [
        'commerce.order.confirmed',
        'membership.unknown',
        'membership.deleted',
        'user.invited',
        'membership',
        '',
      ];
      for (const type of unrelatedTypes) {
        const event = {
          id: generateUlid(),
          type,
          tenantId: generateUlid(),
          actorId: generateUlid(),
          occurredAt: nowUtc(),
          requestId: 'req_1',
          schemaVersion: 1,
          payload: {},
        };
        expect(isMembershipEvent(event)).toBe(false);
      }
    });

    it('returns false for non-event values without throwing', () => {
      const falsyValues = [
        null,
        undefined,
        123,
        'string',
        true,
        false,
        [],
        {},
        { type: 123 },
        { type: null },
        { type: undefined },
        { type: {} },
        Object.create(null),
      ];

      for (const val of falsyValues) {
        expect(() => isMembershipEvent(val)).not.toThrow();
        expect(isMembershipEvent(val)).toBe(false);
      }
    });
  });

  describe('describeMembershipEvent', () => {
    const actorUlid = generateUlid();
    const targetUlid = generateUlid();
    const otherUlid = generateUlid();

    it('describes kind "invited" with masked email and 8-char truncated user identifier', () => {
      const rawEmail = 'alice.johnson@corporate.org';
      const maskedEmailRes = maskLoginEmail(rawEmail);
      expect(isOk(maskedEmailRes)).toBe(true);
      const expectedMasked = isOk(maskedEmailRes) ? maskedEmailRes.value : '';

      const input = createValidInput('invited', {
        email: rawEmail,
        role: 'member',
        invitedBy: actorUlid,
      });
      const buildRes = buildMembershipEvent(input);
      expect(isOk(buildRes)).toBe(true);
      if (isOk(buildRes)) {
        const descRes = describeMembershipEvent(buildRes.value);
        expect(isOk(descRes)).toBe(true);
        if (isOk(descRes)) {
          const desc = descRes.value;
          // Must contain Cyrillic text
          expect(/[а-яА-ЯёЁ]/.test(desc)).toBe(true);

          // Must mask email: contains masked email, does NOT contain raw unmasked email
          expect(desc).toContain(expectedMasked);
          expect(desc).not.toContain(rawEmail);

          // Must truncate user ID to 8 characters: contains prefix, does NOT contain full 26-char ULID
          expect(desc).toContain(actorUlid.slice(0, 8));
          expect(desc).not.toContain(actorUlid);
        }
      }
    });

    it('describes kind "accepted" with truncated user identifier and Russian text', () => {
      const input = createValidInput('accepted', {
        userId: targetUlid,
        role: 'admin',
        inviteId: otherUlid,
      });
      const buildRes = buildMembershipEvent(input);
      expect(isOk(buildRes)).toBe(true);
      if (isOk(buildRes)) {
        const descRes = describeMembershipEvent(buildRes.value);
        expect(isOk(descRes)).toBe(true);
        if (isOk(descRes)) {
          const desc = descRes.value;
          expect(/[а-яА-ЯёЁ]/.test(desc)).toBe(true);
          expect(desc).toContain(targetUlid.slice(0, 8));
          expect(desc).not.toContain(targetUlid);
        }
      }
    });

    it('describes kind "left" with truncated user identifier and Russian text', () => {
      const input = createValidInput('left', {
        userId: targetUlid,
        previousRole: 'admin',
      });
      const buildRes = buildMembershipEvent(input);
      expect(isOk(buildRes)).toBe(true);
      if (isOk(buildRes)) {
        const descRes = describeMembershipEvent(buildRes.value);
        expect(isOk(descRes)).toBe(true);
        if (isOk(descRes)) {
          const desc = descRes.value;
          expect(/[а-яА-ЯёЁ]/.test(desc)).toBe(true);
          expect(desc).toContain(targetUlid.slice(0, 8));
          expect(desc).not.toContain(targetUlid);
        }
      }
    });

    it('describes kind "removed" with truncated target and actor identifiers and Russian text', () => {
      const input = createValidInput('removed', {
        userId: targetUlid,
        previousRole: 'member',
        removedBy: actorUlid,
        cause: 'removed_by_admin',
      });
      const buildRes = buildMembershipEvent(input);
      expect(isOk(buildRes)).toBe(true);
      if (isOk(buildRes)) {
        const descRes = describeMembershipEvent(buildRes.value);
        expect(isOk(descRes)).toBe(true);
        if (isOk(descRes)) {
          const desc = descRes.value;
          expect(/[а-яА-ЯёЁ]/.test(desc)).toBe(true);
          expect(desc).toContain(targetUlid.slice(0, 8));
          expect(desc).not.toContain(targetUlid);
          expect(desc).toContain(actorUlid.slice(0, 8));
          expect(desc).not.toContain(actorUlid);
        }
      }
    });

    it('describes kind "ownershipTransferred" with truncated from and to identifiers and Russian text', () => {
      const input = createValidInput('ownershipTransferred', {
        fromUserId: actorUlid,
        toUserId: targetUlid,
      });
      const buildRes = buildMembershipEvent(input);
      expect(isOk(buildRes)).toBe(true);
      if (isOk(buildRes)) {
        const descRes = describeMembershipEvent(buildRes.value);
        expect(isOk(descRes)).toBe(true);
        if (isOk(descRes)) {
          const desc = descRes.value;
          expect(/[а-яА-ЯёЁ]/.test(desc)).toBe(true);
          expect(desc).toContain(actorUlid.slice(0, 8));
          expect(desc).not.toContain(actorUlid);
          expect(desc).toContain(targetUlid.slice(0, 8));
          expect(desc).not.toContain(targetUlid);
        }
      }
    });

    it('describes kind "roleChanged" with truncated user identifier and Russian text', () => {
      const input = createValidInput('roleChanged', {
        userId: targetUlid,
        fromRole: 'guest',
        toRole: 'member',
      });
      const buildRes = buildMembershipEvent(input);
      expect(isOk(buildRes)).toBe(true);
      if (isOk(buildRes)) {
        const descRes = describeMembershipEvent(buildRes.value);
        expect(isOk(descRes)).toBe(true);
        if (isOk(descRes)) {
          const desc = descRes.value;
          expect(/[а-яА-ЯёЁ]/.test(desc)).toBe(true);
          expect(desc).toContain(targetUlid.slice(0, 8));
          expect(desc).not.toContain(targetUlid);
        }
      }
    });

    it('returns ValidationError for non-membership event objects or invalid inputs', () => {
      const invalidEvents = [
        null,
        undefined,
        {},
        { type: 'commerce.order.confirmed' },
        { type: 'unrecognized.event.type' },
      ];

      for (const ev of invalidEvents) {
        const res = describeMembershipEvent(ev);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      }
    });
  });

  describe('Acceptance Criteria Mutation Matrix (FND-CORE-45)', () => {
    it('Mutation 1 caught: Extra fields in payload are strictly rejected', () => {
      const input = createValidInput('invited', { sneakField: 'hidden' });
      const res = buildMembershipEvent(input);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
      }
    });

    it('Mutation 2 caught: Required field check cannot be weakened for any event kind', () => {
      const kinds: EventKind[] = [
        'invited',
        'accepted',
        'left',
        'removed',
        'ownershipTransferred',
        'roleChanged',
      ];
      for (const kind of kinds) {
        const input = createValidInput(kind);
        const keys = Object.keys(input.payload as Record<string, unknown>);
        for (const key of keys) {
          const incompletePayload = { ...(input.payload as Record<string, unknown>) };
          delete incompletePayload[key];
          const checkInput = { ...input, payload: incompletePayload };
          const res = buildMembershipEvent(checkInput);
          expect(isErr(res), `Weakened check on ${kind}.${key}`).toBe(true);
          if (isErr(res)) {
            expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
          }
        }
      }
    });

    it('Mutation 3 caught: Email masking in describeMembershipEvent is strictly required', () => {
      const rawEmail = 'secret.executive@enterprise.org';
      const input = createValidInput('invited', {
        email: rawEmail,
        role: 'owner',
        invitedBy: generateUlid(),
      });
      const buildRes = buildMembershipEvent(input);
      expect(isOk(buildRes)).toBe(true);
      if (isOk(buildRes)) {
        const desc = describeMembershipEvent(buildRes.value);
        expect(isOk(desc)).toBe(true);
        if (isOk(desc)) {
          expect(desc.value).not.toContain(rawEmail);
          expect(desc.value).toContain('s***@enterprise.org');
        }
      }
    });

    it('Mutation 4 caught: Identifiers in describeMembershipEvent must be trimmed to 8 characters', () => {
      const longId = generateUlid(); // 26 chars
      const input = createValidInput('left', {
        userId: longId,
        previousRole: 'member',
      });
      const buildRes = buildMembershipEvent(input);
      expect(isOk(buildRes)).toBe(true);
      if (isOk(buildRes)) {
        const desc = describeMembershipEvent(buildRes.value);
        expect(isOk(desc)).toBe(true);
        if (isOk(desc)) {
          expect(desc.value).not.toContain(longId);
          expect(desc.value).toContain(longId.slice(0, 8));
        }
      }
    });

    it('Mutation 5 caught: Schema version must be strictly 1', () => {
      const input = createValidInput('accepted');
      const res = buildMembershipEvent(input);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.schemaVersion).toBe(1);
      }
    });

    it('Mutation 6 caught: createDomainEvent errors must be returned verbatim without wrapping', () => {
      const input = createValidInput('roleChanged', {}, { eventId: 'invalid-ulid-trigger' });
      const res = buildMembershipEvent(input);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'id', reason: 'invalid_ulid' });
      }
    });

    it('Mutation 7 caught: Empty string in payload fields is rejected with invalid_value', () => {
      const input = createValidInput('invited', { email: '' });
      const res = buildMembershipEvent(input);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
      }
    });

    it('Mutation 8 caught: Non-string values in payload fields are rejected with invalid_value', () => {
      const input = createValidInput('accepted', { inviteId: 12345 });
      const res = buildMembershipEvent(input);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
      }
    });

    it('Mutation 9 caught: Whitespace-only string in payload fields is rejected with invalid_value', () => {
      const input = createValidInput('ownershipTransferred', { fromUserId: '   ' });
      const res = buildMembershipEvent(input);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
      }
    });
  });

  describe('FND-CORE-62: VALID_ROLES alignment with ORGANIZATION_ROLES', () => {
    it('accepts every role from ORGANIZATION_ROLES across all role-bearing event kinds', () => {
      for (const role of ORGANIZATION_ROLES) {
        expect(isOk(buildMembershipEvent(createValidInput('invited', { role })))).toBe(true);
        expect(isOk(buildMembershipEvent(createValidInput('accepted', { role })))).toBe(true);
        expect(isOk(buildMembershipEvent(createValidInput('left', { previousRole: role })))).toBe(true);
        expect(isOk(buildMembershipEvent(createValidInput('removed', { previousRole: role })))).toBe(true);
        expect(isOk(buildMembershipEvent(createValidInput('roleChanged', { fromRole: 'member', toRole: role })))).toBe(true);
        expect(isOk(buildMembershipEvent(createValidInput('roleChanged', { fromRole: role, toRole: 'admin' })))).toBe(true);
      }
    });

    it('rejects any role not in ORGANIZATION_ROLES with payload/invalid_value', () => {
      const invalidRoles = ['superadmin', 'root', 'user', 'viewer', 'manager', 'moderator', 'OWNER', 'Admin'];
      for (const role of invalidRoles) {
        const res = buildMembershipEvent(createValidInput('invited', { role }));
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({ field: 'payload', reason: 'invalid_value' });
        }
      }
    });
  });
});

