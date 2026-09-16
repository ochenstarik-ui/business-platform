import {
  generateUlid,
  type Cursor,
  type FilterSpec,
  type Page,
  type SortSpec,
  type Ulid,
  type InviteRole,
  type InviteState,
  type RandomBytes,
} from '@krona/core';

import { AuthorizedActionExecutor } from './audit.js';
import { ApplicationTransaction } from './transaction.js';

export const INVITE_FIELDS = [
  'id',
  'email',
  'role_id',
  'state',
  'created_at',
  'expires_at',
  'accepted_at',
] as const;

export type InviteField = (typeof INVITE_FIELDS)[number];

export type Invite = Readonly<{
  id: Ulid;
  email: string;
  role: InviteRole;
  role_id: Ulid;
  invited_by: Ulid;
  state: InviteState;
  expires_at: string;
  created_at: string;
  accepted_at: string | null;
}>;

export type InviteWithSecret = Invite &
  Readonly<{
    token: string;
    secret: string;
  }>;

export type InviteWrite = Readonly<{
  email: string;
  role?: InviteRole | string;
  role_id?: string;
}>;

export type AcceptInviteInput = Readonly<{
  token?: string;
  secret?: string;
  email: string;
}>;

export type InviteListOptions = Readonly<{
  cursor?: Cursor;
  limit: number;
  query?: string;
  sort: SortSpec<InviteField>;
  filter?: FilterSpec<InviteField>;
}>;

export function parseInviteListOptions(_parameters: URLSearchParams): InviteListOptions {
  throw new Error('не реализовано');
}

export class InvitesService {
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

  public async list(_options: InviteListOptions): Promise<Page<Invite>> {
    throw new Error('не реализовано');
  }

  public async get(_id: string): Promise<Invite> {
    throw new Error('не реализовано');
  }

  public async issue(_value: unknown): Promise<InviteWithSecret> {
    throw new Error('не реализовано');
  }

  public async create(_value: unknown): Promise<InviteWithSecret> {
    throw new Error('не реализовано');
  }

  public async accept(_value: unknown): Promise<Invite> {
    throw new Error('не реализовано');
  }

  public async acceptInvite(_value: unknown): Promise<Invite> {
    throw new Error('не реализовано');
  }
}
