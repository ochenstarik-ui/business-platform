import {
  generateUlid,
  permission,
  type Cursor,
  type FilterSpec,
  type OrganizationRole,
  type Page,
  type RandomBytes,
  type SortSpec,
  type Ulid,
} from '@krona/core';

import { AuthorizedActionExecutor } from './audit.js';
import { ApplicationTransaction } from './transaction.js';

export const READ_MEMBERS = {
  anyOf: [permission('members:read'), permission('organization:read')],
} as const;

export const WRITE_MEMBERS = {
  anyOf: [permission('members:write'), permission('organization:write')],
} as const;

export const MEMBER_PERMISSIONS = {
  read: READ_MEMBERS,
  write: WRITE_MEMBERS,
} as const;

export const MEMBER_FIELDS = ['id', 'email', 'role', 'joined_at'] as const;

export type MemberField = (typeof MEMBER_FIELDS)[number];

export type Member = Readonly<{
  id: Ulid;
  email: string;
  role: OrganizationRole;
  joined_at: string;
}>;

export type ChangeMemberRoleInput = Readonly<{
  id?: string;
  member_id?: string;
  role: OrganizationRole | string;
  [key: string]: unknown;
}>;

export type RemoveMemberInput = Readonly<{
  id?: string;
  member_id?: string;
  [key: string]: unknown;
}>;

export type MemberListOptions = Readonly<{
  cursor?: Cursor;
  limit: number;
  query?: string;
  sort: SortSpec<MemberField>;
  filter?: FilterSpec<MemberField>;
}>;

export function parseMemberListOptions(_parameters: URLSearchParams): MemberListOptions {
  throw new Error('не реализовано');
}

export class MembersService {
  private readonly audited!: AuthorizedActionExecutor;
  private readonly cursorSecret!: string;
  private readonly createId!: () => Ulid;
  private readonly randomBytes!: RandomBytes;

  public constructor(
    private readonly transaction: ApplicationTransaction,
    _cursorSecretOrCreateId?: string | (() => Ulid),
    _createId: () => Ulid = generateUlid,
    _randomBytes?: RandomBytes,
  ) {
    throw new Error('не реализовано');
  }

  public async list(_options: MemberListOptions): Promise<Page<Member>> {
    throw new Error('не реализовано');
  }

  public async listMembers(_options: MemberListOptions): Promise<Page<Member>> {
    throw new Error('не реализовано');
  }

  public async get(_id: string): Promise<Member> {
    throw new Error('не реализовано');
  }

  public async getMember(_id: string): Promise<Member> {
    throw new Error('не реализовано');
  }

  public async assignRole(_idOrInput: unknown, _maybeInput?: unknown): Promise<Member> {
    throw new Error('не реализовано');
  }

  public async changeRole(_idOrInput: unknown, _maybeInput?: unknown): Promise<Member> {
    throw new Error('не реализовано');
  }

  public async removeMember(_idOrInput: unknown, _maybeInput?: unknown): Promise<unknown> {
    throw new Error('не реализовано');
  }

  public async remove(_idOrInput: unknown, _maybeInput?: unknown): Promise<unknown> {
    throw new Error('не реализовано');
  }
}
