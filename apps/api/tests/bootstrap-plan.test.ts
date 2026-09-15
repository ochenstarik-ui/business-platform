import { describe, expect, it } from 'vitest';

import { isErr, isOk, ValidationError } from '@krona/core';

import {
  BOOTSTRAP_ADMIN_PERMISSIONS,
  buildBootstrapPlan,
  type BootstrapAdminInput,
  type BootstrapIds,
  type BootstrapPlan,
} from '../src/db/bootstrap-plan.js';
import * as apiIndex from '../src/index.js';

describe('FND-API-40: buildBootstrapPlan and BOOTSTRAP_ADMIN_PERMISSIONS', () => {
  const validIds: BootstrapIds = {
    tenantId: '01ARZ3NDEKTSV4RRFFQ69G5FA1',
    userId: '01ARZ3NDEKTSV4RRFFQ69G5FA2',
    roleId: '01ARZ3NDEKTSV4RRFFQ69G5FA3',
  };

  const validPasswordHash =
    '$scrypt$N=16384,r=8,p=1$c29tZXNhbHQ$dGVzdGhhc2h2YWx1ZXNwZWNpZmljYXRpb24';

  const validSecretPassword = 'Correct-Horse-Battery-Staple-99!';

  const validRawInput: BootstrapAdminInput = {
    tenantName: 'Acme Enterprises',
    email: 'admin.super+ops@krona-platform.example',
    password: validSecretPassword,
    defaultLocale: 'ru-RU',
  };

  describe('Exports and Surface Signatures', () => {
    it('exports buildBootstrapPlan function from bootstrap-plan module', () => {
      expect(typeof buildBootstrapPlan).toBe('function');
    });

    it('re-exports buildBootstrapPlan from apps/api/src/index.ts', () => {
      expect(typeof (apiIndex as Record<string, unknown>).buildBootstrapPlan).toBe('function');
      expect((apiIndex as Record<string, unknown>).buildBootstrapPlan).toBe(buildBootstrapPlan);
    });

    it('exports BOOTSTRAP_ADMIN_PERMISSIONS constant from bootstrap-plan module', () => {
      expect(Array.isArray(BOOTSTRAP_ADMIN_PERMISSIONS)).toBe(true);
      expect(BOOTSTRAP_ADMIN_PERMISSIONS.length).toBeGreaterThanOrEqual(6);
    });

    it('re-exports BOOTSTRAP_ADMIN_PERMISSIONS from apps/api/src/index.ts', () => {
      expect(Array.isArray((apiIndex as Record<string, unknown>).BOOTSTRAP_ADMIN_PERMISSIONS)).toBe(true);
      expect((apiIndex as Record<string, unknown>).BOOTSTRAP_ADMIN_PERMISSIONS).toBe(
        BOOTSTRAP_ADMIN_PERMISSIONS,
      );
    });

    it('contains all required permissions in BOOTSTRAP_ADMIN_PERMISSIONS', () => {
      const required = [
        'contacts:read',
        'contacts:write',
        'context:read',
        'orders:read',
        'orders:write',
        'session:revoke',
      ];
      for (const perm of required) {
        expect(BOOTSTRAP_ADMIN_PERMISSIONS).toContain(perm);
      }
    });
  });

  describe('Happy Path: Plan Generation', () => {
    it('returns an Ok Result with valid BootstrapPlan structure', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      const plan: BootstrapPlan = result.value;
      expect(plan).toBeDefined();
      expect(plan.ids).toEqual(validIds);
      expect(typeof plan.normalizedEmail).toBe('string');
      expect(plan.normalizedEmail).toBe('admin.super+ops@krona-platform.example');
      expect(Array.isArray(plan.statements)).toBe(true);
      expect(plan.statements).toHaveLength(4);
    });

    it('defaults defaultLocale to ru-RU when omitted from input', () => {
      const inputWithoutLocale: BootstrapAdminInput = {
        tenantName: 'Acme Enterprises',
        email: 'admin@example.com',
        password: validSecretPassword,
      };

      const result = buildBootstrapPlan(inputWithoutLocale, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      const tenantsStmt = result.value.statements[0];
      expect(tenantsStmt.params).toContain('ru-RU');
    });

    it('respects explicit defaultLocale when provided', () => {
      const inputWithEn: BootstrapAdminInput = {
        tenantName: 'Global Corp',
        email: 'admin@example.com',
        password: validSecretPassword,
        defaultLocale: 'en-US',
      };

      const result = buildBootstrapPlan(inputWithEn, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      const tenantsStmt = result.value.statements[0];
      expect(tenantsStmt.params).toContain('en-US');
      expect(tenantsStmt.params).not.toContain('ru-RU');
    });

    it('normalizes email with uppercase and leading/trailing whitespace', () => {
      const input: BootstrapAdminInput = {
        tenantName: 'Acme',
        email: '  Admin.User+tag@Example.COM  ',
        password: validSecretPassword,
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      expect(result.value.normalizedEmail).toBe('admin.user+tag@example.com');

      const usersStmt = result.value.statements[2];
      expect(usersStmt.params).toContain('admin.user+tag@example.com');
    });

    it('trims tenantName in plan parameters', () => {
      const input: BootstrapAdminInput = {
        tenantName: '   Spaced Tenant Name   ',
        email: 'admin@example.com',
        password: validSecretPassword,
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      const tenantsStmt = result.value.statements[0];
      expect(tenantsStmt.params).toContain('Spaced Tenant Name');
      expect(tenantsStmt.params).not.toContain('   Spaced Tenant Name   ');
    });
  });

  describe('Statement Ordering and Integrity (Foreign Key Constraints)', () => {
    it('contains exactly four statements in order: tenants -> roles -> users -> user_roles', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      const [s0, s1, s2, s3] = result.value.statements;

      // 1. tenants
      expect(s0.sql.toLowerCase()).toContain('tenants');
      expect(s0.sql.toLowerCase()).not.toContain('user_roles');
      expect(s0.params).toContain(validIds.tenantId);

      // 2. roles
      expect(s1.sql.toLowerCase()).toContain('roles');
      expect(s1.sql.toLowerCase()).not.toContain('user_roles');
      expect(s1.params).toContain(validIds.roleId);
      expect(s1.params).toContain(validIds.tenantId);

      // 3. users
      expect(s2.sql.toLowerCase()).toContain('users');
      expect(s2.sql.toLowerCase()).not.toContain('user_roles');
      expect(s2.params).toContain(validIds.userId);
      expect(s2.params).toContain(validIds.tenantId);
      expect(s2.params).toContain(validPasswordHash);

      // 4. user_roles
      expect(s3.sql.toLowerCase()).toContain('user_roles');
      expect(s3.params).toContain(validIds.tenantId);
      expect(s3.params).toContain(validIds.userId);
      expect(s3.params).toContain(validIds.roleId);
    });

    it('ensures roles statement associates permissions with BOOTSTRAP_ADMIN_PERMISSIONS', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      const rolesStmt = result.value.statements[1];
      const paramsJoined = rolesStmt.params.join(' ');
      for (const perm of BOOTSTRAP_ADMIN_PERMISSIONS) {
        expect(paramsJoined).toContain(perm);
      }
    });

    it('strictly parameterizes all dynamic values with $1, $2, ... placeholders', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      for (const stmt of result.value.statements) {
        expect(typeof stmt.sql).toBe('string');
        expect(Array.isArray(stmt.params)).toBe(true);

        for (const p of stmt.params) {
          expect(typeof p).toBe('string');
        }

        const matches = stmt.sql.match(/\$[0-9]+/g) ?? [];
        expect(matches.length).toBe(stmt.params.length);

        for (let i = 0; i < stmt.params.length; i++) {
          expect(matches[i]).toBe(`$${i + 1}`);
        }
      }
    });

    it('never embeds tenantName, normalizedEmail, passwordHash, or IDs directly in SQL text', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      for (const stmt of result.value.statements) {
        expect(stmt.sql).not.toContain(validRawInput.tenantName);
        expect(stmt.sql).not.toContain(validRawInput.email);
        expect(stmt.sql).not.toContain(result.value.normalizedEmail);
        expect(stmt.sql).not.toContain(validPasswordHash);
        expect(stmt.sql).not.toContain(validIds.tenantId);
        expect(stmt.sql).not.toContain(validIds.userId);
        expect(stmt.sql).not.toContain(validIds.roleId);
      }
    });
  });

  describe('Security: Strict Password Confidentiality', () => {
    it('NEVER includes the raw password in any SQL query of any statement', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      for (let i = 0; i < result.value.statements.length; i++) {
        const stmt = result.value.statements[i];
        expect(stmt.sql).not.toContain(validSecretPassword);
      }
    });

    it('NEVER includes the raw password in any parameter of any statement', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      for (let i = 0; i < result.value.statements.length; i++) {
        const stmt = result.value.statements[i];
        for (const param of stmt.params) {
          expect(param).not.toContain(validSecretPassword);
        }
      }
    });

    it('NEVER contains the raw password anywhere in the returned plan object', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      const serialized = JSON.stringify(result.value);
      expect(serialized).not.toContain(validSecretPassword);
    });

    it('NEVER includes the raw password in error details or message when policy fails', () => {
      const weakPassword = 'weak';
      const input: BootstrapAdminInput = {
        ...validRawInput,
        password: weakPassword,
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      const serialized = JSON.stringify(result.error);
      expect(serialized).not.toContain(weakPassword);
      expect(result.error.message).not.toContain(weakPassword);
    });
  });

  describe('Validation: Password Policy (FND-CORE-20)', () => {
    it('rejects passwords shorter than 12 characters with policy_violation', () => {
      const input = {
        ...validRawInput,
        password: 'Short1!a',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'password',
        reason: 'policy_violation',
      });
    });

    it('rejects passwords without uppercase characters', () => {
      const input = {
        ...validRawInput,
        password: 'all_lowercase_12345!',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'password',
        reason: 'policy_violation',
      });
    });

    it('rejects passwords without lowercase characters', () => {
      const input = {
        ...validRawInput,
        password: 'ALL_UPPERCASE_12345!',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'password',
        reason: 'policy_violation',
      });
    });

    it('rejects passwords without numeric digits', () => {
      const input = {
        ...validRawInput,
        password: 'NoDigitsAllowedHere!',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'password',
        reason: 'policy_violation',
      });
    });

    it('rejects passwords containing email identity parts', () => {
      const input = {
        ...validRawInput,
        email: 'alex.smith@example.com',
        password: 'AlexSmith123456!',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'password',
        reason: 'policy_violation',
      });
    });

    it('rejects non-string password', () => {
      const input = {
        ...validRawInput,
        password: 123456789012,
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'password',
        reason: 'policy_violation',
      });
    });
  });

  describe('Validation: Email', () => {
    it('rejects email missing @ character', () => {
      const input = {
        ...validRawInput,
        email: 'invalid-email-no-at',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'email',
        reason: 'invalid_value',
      });
    });

    it('rejects empty string email', () => {
      const input = {
        ...validRawInput,
        email: '',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'email',
        reason: 'invalid_value',
      });
    });

    it('rejects whitespace-only email', () => {
      const input = {
        ...validRawInput,
        email: '   ',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'email',
        reason: 'invalid_value',
      });
    });

    it('rejects non-string email', () => {
      const input = {
        ...validRawInput,
        email: null,
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'email',
        reason: 'invalid_value',
      });
    });
  });

  describe('Validation: tenantName', () => {
    it('rejects empty tenantName', () => {
      const input = {
        ...validRawInput,
        tenantName: '',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'tenantName',
        reason: 'invalid_value',
      });
    });

    it('rejects whitespace-only tenantName', () => {
      const input = {
        ...validRawInput,
        tenantName: '    ',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'tenantName',
        reason: 'invalid_value',
      });
    });

    it('rejects tenantName exceeding 255 characters', () => {
      const input = {
        ...validRawInput,
        tenantName: 'a'.repeat(256),
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'tenantName',
        reason: 'invalid_value',
      });
    });

    it('accepts tenantName of exactly 255 characters after trimming', () => {
      const exact255 = 'x'.repeat(255);
      const input = {
        ...validRawInput,
        tenantName: `  ${exact255}  `,
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      expect(result.value.statements[0].params).toContain(exact255);
    });

    it('rejects non-string tenantName', () => {
      const input = {
        ...validRawInput,
        tenantName: 12345,
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'tenantName',
        reason: 'invalid_value',
      });
    });
  });

  describe('Validation: defaultLocale', () => {
    it('rejects empty string defaultLocale', () => {
      const input = {
        ...validRawInput,
        defaultLocale: '',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'defaultLocale',
        reason: 'invalid_value',
      });
    });

    it('rejects defaultLocale longer than 35 characters', () => {
      const input = {
        ...validRawInput,
        defaultLocale: 'x'.repeat(36),
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'defaultLocale',
        reason: 'invalid_value',
      });
    });

    it('rejects non-string defaultLocale', () => {
      const input = {
        ...validRawInput,
        defaultLocale: 42,
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'defaultLocale',
        reason: 'invalid_value',
      });
    });
  });

  describe('Validation: BootstrapIds (Crockford ULID)', () => {
    it('rejects missing or malformed ids object', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: null as unknown as BootstrapIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'ids',
        reason: 'invalid_value',
      });
    });

    it('rejects tenantId with invalid length (25 chars)', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: {
          ...validIds,
          tenantId: '01ARZ3NDEKTSV4RRFFQ69G5FA',
        },
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'ids',
        reason: 'invalid_value',
      });
    });

    it('rejects tenantId with invalid length (27 chars)', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: {
          ...validIds,
          tenantId: '01ARZ3NDEKTSV4RRFFQ69G5FA12',
        },
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'ids',
        reason: 'invalid_value',
      });
    });

    it('rejects tenantId containing forbidden Crockford characters (I, L, O, U)', () => {
      for (const badChar of ['I', 'L', 'O', 'U']) {
        const result = buildBootstrapPlan(validRawInput, {
          passwordHash: validPasswordHash,
          ids: {
            ...validIds,
            tenantId: `01ARZ3NDEKTSV4RRFFQ69G5FA${badChar}`,
          },
        });

        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'ids',
            reason: 'invalid_value',
          });
        }
      }
    });

    it('rejects lowercase characters in tenantId', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: {
          ...validIds,
          tenantId: '01arz3ndektsv4rrffq69g5fa1',
        },
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'ids',
        reason: 'invalid_value',
      });
    });

    it('rejects invalid userId ULID', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: {
          ...validIds,
          userId: 'NOT_A_VALID_ULID_STRING!!',
        },
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'ids',
        reason: 'invalid_value',
      });
    });

    it('rejects invalid roleId ULID', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: {
          ...validIds,
          roleId: '',
        },
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'ids',
        reason: 'invalid_value',
      });
    });
  });

  describe('Validation: passwordHash', () => {
    it('rejects empty passwordHash', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: '',
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'passwordHash',
        reason: 'invalid_value',
      });
    });

    it('rejects hash not starting with $scrypt$', () => {
      const invalidHashes = [
        '$2b$12$e8Y7a2r3v4b5c6d7e8f9g0h1i2j3k4l5m6n7o8p9q0r1s2t3u4v5w',
        '$argon2id$v=19$m=65536,t=3,p=4$somehash',
        'plain_unhashed_password_string',
        'scrypt$without_leading_dollar',
      ];

      for (const badHash of invalidHashes) {
        const result = buildBootstrapPlan(validRawInput, {
          passwordHash: badHash,
          ids: validIds,
        });

        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'passwordHash',
            reason: 'invalid_value',
          });
        }
      }
    });

    it('rejects non-string passwordHash', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: 12345 as unknown as string,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'passwordHash',
        reason: 'invalid_value',
      });
    });
  });

  describe('Input Object Validation and Pure Function Characteristics', () => {
    it('rejects null input', () => {
      const result = buildBootstrapPlan(null, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
    });

    it('rejects undefined input', () => {
      const result = buildBootstrapPlan(undefined, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
    });

    it('rejects primitive inputs (number, string, boolean)', () => {
      for (const primitive of [123, 'string', true]) {
        const result = buildBootstrapPlan(primitive, {
          passwordHash: validPasswordHash,
          ids: validIds,
        });

        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('is a pure, deterministic function without side-effects', () => {
      const run1 = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });
      const run2 = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(run1)).toBe(true);
      expect(isOk(run2)).toBe(true);
      if (run1.ok && run2.ok) {
        expect(run1.value).toEqual(run2.value);
      }
    });
  });
});
