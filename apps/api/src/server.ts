import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@krona/core';

import { requirePermission } from './authorization.js';
import { CompaniesService, parseCompanyListOptions } from './companies.js';
import { requireJsonContentType } from './content-type.js';
import { requireJsonAccept } from './json-accept.js';
import { ContactsService, parseContactListOptions } from './contacts.js';
import { InvitesService, parseInviteListOptions } from './invites.js';
import { MembersService, parseMemberListOptions, READ_MEMBERS, WRITE_MEMBERS } from './members.js';
import { parseRoleListOptions, READ_ROLES, RolesService, WRITE_ROLES } from './roles.js';
import {
  EntityRecordsService,
  parseEntityRecordListOptions,
  READ_ENTITY_RECORDS,
  WRITE_ENTITY_RECORDS,
} from './entity-records.js';
import {
  EntityTypesService,
  READ_ENTITY_TYPES,
  ENTITY_TYPE_SLUG_REGEX,
  SlugTakenError,
} from './entity-types.js';
import { isUniqueViolation } from './db-errors.js';
import { PERMISSION_CONTEXT_READ } from './permissions.js';
import {
  FieldDefinitionsService,
  READ_FIELD_DEFINITIONS,
  WRITE_FIELD_DEFINITIONS,
} from './field-definitions.js';
import {
  ModuleSettingsService,
  READ_MODULE_SETTINGS,
  WRITE_MODULE_SETTINGS,
} from './module-settings.js';
import {
  ModuleInstallConflictError,
  ModuleInvalidInputError,
  ModulesService,
  requireSettingsRead,
  requireTenantOwner,
  type InstallModuleInput,
  type RemoveModuleInput,
  type SetModuleStateInput,
} from './modules.js';
import {
  DashboardService,
  dashboardOptionsFromEnvironment,
  parseDashboardQuery,
} from './dashboard.js';
import { createDatabasePool } from './database-pool.js';
import { HistoryService, parseHistoryListOptions, type HistoryEntityType } from './history.js';
import {
  InvalidCredentialsError,
  PasswordAuthenticationService,
  passwordAuthenticationOptionsFromEnvironment,
  type LoginResult,
} from './password-auth.js';
import { OrdersService, parseOrderListOptions } from './orders.js';
import { createReadinessChecker, type DependencyStatus } from './readiness.js';
import { runWithRequestContext } from './request-context.js';
import { SessionService, type SessionTokens } from './session.js';
import { ApplicationTransaction } from './transaction.js';
import { securityHeaders, type SecurityHeaderOptions } from './security-headers.js';
import { type ModuleHost, normalizeApiPath } from './module-host.js';
import { type ModuleHttpOutcome } from './module-http.js';
import { resolveModuleHostFromEnvironment } from './module-host-env.js';
import {
  type ModuleAddressResolver,
  type ModuleDispatchFetch,
  type ModuleDispatchLogger,
  forwardRequestToModule,
} from './module-dispatch.js';
import {
  TenantDomainLookupService,
  TenantNotFoundError,
  tenantDomainLookupOptionsFromEnvironment,
} from './tenant-domain-lookup.js';
import { MfaSecretStore } from './mfa-secret-store.js';
import { MfaEnrollmentService } from './mfa-enrollment.js';
import { LoginChallengeService } from './login-challenge.js';
import {
  parseTrustedProxies,
  resolveSourceAddress,
  sourceAddress,
  trustedProxiesFromEnvironment,
} from './trusted-proxy.js';

const ULID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const MAX_BODY_BYTES = 1_048_576;

type ReadinessCheck = () => Promise<DependencyStatus>;

export type ApiServerOptions = Readonly<{
  readinessCheck: ReadinessCheck;
  sessionService?: Pick<SessionService, 'authenticate' | 'refresh' | 'revoke'>;
  loginService?: Pick<PasswordAuthenticationService, 'login'>;
  tenantLoginService?: Pick<PasswordAuthenticationService, 'loginToTenant'> &
    Partial<Pick<PasswordAuthenticationService, 'completeMfa'>>;
  loginChallengeService?: Pick<LoginChallengeService, 'issue' | 'complete'>;
  tenantDomainLookupService?: Pick<TenantDomainLookupService, 'lookup'>;
  contactsService?: Pick<
    ContactsService,
    'list' | 'listForCompany' | 'get' | 'create' | 'update' | 'delete'
  >;
  companiesService?: Pick<CompaniesService, 'list' | 'get' | 'create' | 'update' | 'delete'>;
  invitesService?: Pick<
    InvitesService,
    | 'list'
    | 'get'
    | 'issue'
    | 'create'
    | 'accept'
    | 'acceptInvite'
    | 'revoke'
    | 'revokeInvite'
  >;
  membersService?: Pick<
    MembersService,
    | 'list'
    | 'listMembers'
    | 'get'
    | 'getMember'
    | 'assignRole'
    | 'changeRole'
    | 'removeMember'
    | 'remove'
  >;
  rolesService?: Pick<RolesService, 'list' | 'get' | 'create' | 'update' | 'remove'>;
  entityRecordsService?: Pick<
    EntityRecordsService,
    | 'list'
    | 'listEntityRecords'
    | 'get'
    | 'getEntityRecord'
    | 'create'
    | 'createEntityRecord'
    | 'update'
    | 'updateEntityRecord'
    | 'delete'
    | 'count'
    | 'countEntityRecords'
  >;
  entityTypesService?: Pick<
    EntityTypesService,
    | 'list'
    | 'listEntityTypes'
    | 'get'
    | 'getEntityType'
    | 'create'
    | 'seedBaseDirectories'
  >;
  fieldDefinitionsService?: Pick<
    FieldDefinitionsService,
    | 'list'
    | 'listFieldDefinitions'
    | 'get'
    | 'getFieldDefinition'
    | 'create'
    | 'createFieldDefinition'
    | 'update'
    | 'updateFieldDefinition'
  >;
  moduleSettingsService?: Pick<
    ModuleSettingsService,
    'getSchema' | 'getValues' | 'saveValues' | 'resetValues'
  >;
  modulesService?: Pick<
    ModulesService,
    'list' | 'install' | 'setState' | 'remove' | 'resolveServiceUrl'
  >;
  dashboardService?: Pick<DashboardService, 'get'>;
  ordersService?: Pick<OrdersService, 'list' | 'get' | 'create' | 'transition'>;
  historyService?: Pick<HistoryService, 'list'>;
  mfaSecretStore?: MfaSecretStore;
  mfaEnrollmentService?: Pick<MfaEnrollmentService, 'start' | 'confirm'>;
  securityHeaderOptions?: SecurityHeaderOptions;
  /** Хост модулей. Не передан — поведение сервера не меняется вовсе. */
  moduleHost?: ModuleHost;
  /** Решатель адреса службы модуля. */
  moduleAddressResolver?: ModuleAddressResolver;
  moduleDispatchTimeoutMs?: number;
  moduleFetch?: ModuleDispatchFetch;
  moduleLogger?: ModuleDispatchLogger;
  /** Множество доверенных посредников для определения адреса источника. */
  trustedProxies?: ReadonlySet<string>;
}>;

function sendJson(response: ServerResponse, statusCode: number, body: unknown): void {
  if (response.headersSent) return;
  response.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    ...(statusCode === 413 ? { connection: 'close' } : {}),
  });
  response.end(JSON.stringify(body));
}

export function resolveRequestId(header: string | string[] | undefined): string {
  if (typeof header === 'string' && (ULID_PATTERN.test(header) || UUID_PATTERN.test(header))) {
    return header;
  }
  return randomUUID();
}

export function applySecurityHeaders(
  response: ServerResponse,
  options?: SecurityHeaderOptions,
): void {
  const headers = securityHeaders(options);
  for (const [name, value] of Object.entries(headers)) {
    response.setHeader(name, value);
  }
}

export { normalizeApiPath };

function bearerToken(request: IncomingMessage): string | undefined {
  const authorization = request.headers.authorization;
  if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) return undefined;
  const token = authorization.slice('Bearer '.length);
  return token === '' ? undefined : token;
}

export {
  parseTrustedProxies,
  resolveSourceAddress,
  sourceAddress,
  trustedProxiesFromEnvironment,
};

export class PayloadTooLargeError extends Error {
  readonly statusCode = 413;
  readonly code = 'PAYLOAD_TOO_LARGE' as const;

  public constructor(message = 'Payload Too Large') {
    super(message);
    this.name = 'PayloadTooLargeError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class UnsupportedMediaTypeError extends Error {
  readonly statusCode = 415;
  readonly code = 'UNSUPPORTED_MEDIA_TYPE' as const;

  public constructor(message = 'Unsupported Media Type') {
    super(message);
    this.name = 'UnsupportedMediaTypeError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class DomainRequiredError extends Error {
  readonly statusCode = 400;
  readonly code = 'DOMAIN_REQUIRED' as const;

  public constructor(message = 'Domain is required') {
    super(message);
    this.name = 'DomainRequiredError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function assertJsonContentType(
  headerOrRequest: IncomingMessage | string | undefined,
): void {
  const header =
    typeof headerOrRequest === 'object' && headerOrRequest !== null && 'headers' in headerOrRequest
      ? (headerOrRequest as IncomingMessage).headers['content-type']
      : (headerOrRequest as string | undefined);
  const result = requireJsonContentType(header);
  if (!result.ok) {
    if (
      typeof headerOrRequest === 'object' &&
      headerOrRequest !== null &&
      'resume' in headerOrRequest &&
      typeof (headerOrRequest as IncomingMessage).resume === 'function'
    ) {
      (headerOrRequest as IncomingMessage).resume();
    }
    throw new UnsupportedMediaTypeError();
  }
}

export class NotAcceptableError extends Error {
  readonly statusCode = 406;
  readonly code = 'NOT_ACCEPTABLE' as const;

  public constructor(message = 'Not Acceptable') {
    super(message);
    this.name = 'NotAcceptableError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function sendNotAcceptableError(response: ServerResponse): void {
  sendJson(response, 406, { status: 'not_acceptable' });
}

export function assertJsonAccept(
  headerOrRequest: IncomingMessage | string | string[] | undefined,
): void {
  const rawHeader =
    typeof headerOrRequest === 'object' && headerOrRequest !== null && 'headers' in headerOrRequest
      ? (headerOrRequest as IncomingMessage).headers['accept']
      : headerOrRequest;
  const header = Array.isArray(rawHeader) ? rawHeader.join(',') : rawHeader;
  const result = requireJsonAccept(header);
  if (!result.ok) {
    if (
      typeof headerOrRequest === 'object' &&
      headerOrRequest !== null &&
      'resume' in headerOrRequest &&
      typeof (headerOrRequest as IncomingMessage).resume === 'function'
    ) {
      (headerOrRequest as IncomingMessage).resume();
    }
    throw new NotAcceptableError();
  }
}

export async function readJsonBody(
  request: IncomingMessage,
  allowEmpty = false,
  maxBytes: number = MAX_BODY_BYTES,
): Promise<unknown> {
  const contentLengthHeader = request.headers['content-length'];
  if (typeof contentLengthHeader === 'string') {
    const contentLength = Number.parseInt(contentLengthHeader, 10);
    if (Number.isSafeInteger(contentLength) && contentLength > maxBytes) {
      request.resume();
      throw new PayloadTooLargeError();
    }
  }

  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    let buffer: Buffer;
    if (Buffer.isBuffer(chunk)) {
      buffer = chunk;
    } else if (typeof chunk === 'string') {
      buffer = Buffer.from(chunk, 'utf8');
    } else {
      buffer = Buffer.from(chunk as Uint8Array);
    }
    size += buffer.byteLength;
    if (size > maxBytes) {
      request.resume();
      throw new PayloadTooLargeError();
    }
    chunks.push(buffer);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (allowEmpty && text.trim() === '') return {};
  return JSON.parse(text) as unknown;
}

async function readDeleteJsonBody(
  request: IncomingMessage,
): Promise<Record<string, unknown> | undefined> {
  try {
    const parsed = await readJsonBody(request, true);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return undefined;
    }
    return parsed as Record<string, unknown>;
  } catch (error: unknown) {
    if (error instanceof PayloadTooLargeError) {
      throw error;
    }
    return undefined;
  }
}

function serializeTokens(tokens: SessionTokens): Readonly<{
  access_token: string;
  refresh_token: string;
  access_expires_at: string;
  refresh_expires_at: string;
}> {
  return {
    access_token: tokens.accessToken,
    refresh_token: tokens.refreshToken,
    access_expires_at: tokens.accessExpiresAt.toISOString(),
    refresh_expires_at: tokens.refreshExpiresAt.toISOString(),
  };
}

function serializeLogin(result: LoginResult): unknown {
  return { status: 'ok', user: result.user, tokens: result.tokens, ...serializeTokens(result.tokens) };
}

function sendUnsupportedMediaTypeError(response: ServerResponse): void {
  sendJson(response, 415, { status: 'unsupported_media_type' });
}

function sendAuthenticatedError(response: ServerResponse, error: unknown): void {
  if (
    error instanceof UnsupportedMediaTypeError ||
    (error instanceof ValidationError &&
      (error.details as Record<string, unknown> | undefined)?.reason === 'unsupported_media_type')
  ) {
    sendUnsupportedMediaTypeError(response);
    return;
  }
  if (
    error instanceof NotAcceptableError ||
    (error instanceof ValidationError &&
      (error.details as Record<string, unknown> | undefined)?.reason === 'not_acceptable')
  ) {
    sendNotAcceptableError(response);
    return;
  }
  if (error instanceof SyntaxError) {
    sendJson(response, 400, { status: 'invalid_body' });
    return;
  }
  if (error instanceof PayloadTooLargeError) {
    sendJson(response, 413, { status: 'payload_too_large' });
    return;
  }
  if (error instanceof NotFoundError) {
    sendJson(response, 404, { status: 'not_found' });
    return;
  }
  if (error instanceof ValidationError) {
    sendJson(response, 422, {
      errors: [{ code: error.code, message: error.message, details: error.details ?? {} }],
    });
    return;
  }
  if (error instanceof ConflictError) {
    if ((error.details as Record<string, unknown> | undefined)?.reason === 'slug_taken') {
      sendJson(response, 409, { error: { reason: 'slug_taken' } });
      return;
    }
    sendJson(response, 409, {
      errors: [{ code: error.code, message: error.message, details: error.details ?? {} }],
    });
    return;
  }
  sendJson(response, 500, { status: 'internal_error' });
}

function contactIdFromPath(pathname: string): string | undefined {
  return /^\/contacts\/([^/]+)$/.exec(pathname)?.[1];
}

function companyIdFromPath(pathname: string): string | undefined {
  return /^\/companies\/([^/]+)$/.exec(pathname)?.[1];
}

function companyContactsIdFromPath(pathname: string): string | undefined {
  return /^\/companies\/([^/]+)\/contacts$/.exec(pathname)?.[1];
}

function orderIdFromPath(pathname: string): string | undefined {
  return /^\/orders\/([^/]+)$/.exec(pathname)?.[1];
}

function inviteIdFromPath(pathname: string): string | undefined {
  return /^\/invites\/([^/]+)$/.exec(pathname)?.[1];
}

function inviteAcceptIdFromPath(pathname: string): string | undefined {
  return /^\/invites\/([^/]+)\/accept$/.exec(pathname)?.[1];
}

function inviteRevokeIdFromPath(pathname: string): string | undefined {
  return /^\/invites\/([^/]+)\/revoke$/.exec(pathname)?.[1];
}

function memberIdFromPath(pathname: string): string | undefined {
  return /^\/members\/([^/]+)$/.exec(pathname)?.[1];
}

function memberRoleIdFromPath(pathname: string): string | undefined {
  return /^\/members\/([^/]+)\/role$/.exec(pathname)?.[1];
}

function memberRemoveIdFromPath(pathname: string): string | undefined {
  return /^\/members\/([^/]+)\/remove$/.exec(pathname)?.[1];
}

function roleIdFromPath(pathname: string): string | undefined {
  return /^\/roles\/([^/]+)$/.exec(pathname)?.[1];
}

function historyTargetFromPath(
  pathname: string,
): Readonly<{ entityType: HistoryEntityType; entityId: string }> | undefined {
  const match = /^\/(contacts|companies)\/([^/]+)\/history$/.exec(pathname);
  if (match === null) return undefined;
  return {
    entityType: match[1] === 'contacts' ? 'contact' : 'company',
    entityId: match[2]!,
  };
}

function orderCommandFromPath(
  pathname: string,
): Readonly<{ orderId: string; command: 'confirm' | 'cancel' }> | undefined {
  const match = /^\/orders\/([^/]+)\/(confirm|cancel)$/.exec(pathname);
  if (match === null) return undefined;
  return { orderId: match[1]!, command: match[2] as 'confirm' | 'cancel' };
}

function commandBody(value: unknown, event: 'confirm' | 'cancel'): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { event };
  return { ...(value as Record<string, unknown>), event };
}

function entityRecordPathIds(
  pathname: string,
): Readonly<{ entityTypeId?: string; recordId: string }> | undefined {
  const matchTwo = /^\/entity-records\/([^/]+)\/([^/]+)$/.exec(pathname);
  if (matchTwo) {
    return { entityTypeId: matchTwo[1]!, recordId: matchTwo[2]! };
  }
  const matchOne = /^\/entity-records\/([^/]+)$/.exec(pathname);
  if (matchOne) {
    return { recordId: matchOne[1]! };
  }
  return undefined;
}

function entityTypePathId(pathname: string): string | undefined {
  const match = /^\/entity-types\/([^/]+)$/.exec(pathname);
  return match ? match[1]! : undefined;
}

function fieldDefinitionPathIds(
  pathname: string,
): Readonly<{ entityTypeId?: string; fieldDefinitionId: string }> | undefined {
  const matchTwo = /^\/field-definitions\/([^/]+)\/([^/]+)$/.exec(pathname);
  if (matchTwo) {
    return { entityTypeId: matchTwo[1]!, fieldDefinitionId: matchTwo[2]! };
  }
  const matchOne = /^\/field-definitions\/([^/]+)$/.exec(pathname);
  if (matchOne) {
    return { fieldDefinitionId: matchOne[1]! };
  }
  return undefined;
}

export function moduleSettingsPath(pathname: string): {
  moduleId: string;
  action?: 'schema' | 'values' | 'reset';
} | undefined {
  const match = /^\/module-settings\/([a-zA-Z0-9._-]+)(?:\/(schema|values|reset))?$/.exec(pathname);
  if (!match) return undefined;
  const action = match[2] as 'schema' | 'values' | 'reset' | undefined;
  return {
    moduleId: decodeURIComponent(match[1]!),
    ...(action !== undefined ? { action } : {}),
  };
}

/** Exact roots of built-in HTTP routes (single source for Caddy sync). */
export const BUILTIN_ROUTE_ROOTS = [
  '/health',
  '/ready',
  '/dashboard',
  '/context',
  '/sessions',
  '/contacts',
  '/companies',
  '/invites',
  '/members',
  '/roles',
  '/orders',
  '/history',
  '/entity-records',
  '/entity-types',
  '/field-definitions',
  '/module-settings',
  '/modules',
  '/mfa',
  '/api/v1',
] as const;

export type BuiltinRouteRoot = (typeof BUILTIN_ROUTE_ROOTS)[number];

export function isBuiltinRoute(pathname: string): boolean {
  for (const root of BUILTIN_ROUTE_ROOTS) {
    if (pathname === root || pathname.startsWith(`${root}/`)) {
      return true;
    }
  }
  return false;
}

export function resolveModuleRequiredPermission(
  moduleHost: ModuleHost,
  pathname: string,
): readonly string[] | null | undefined {
  if (typeof moduleHost !== 'object' || moduleHost === null) {
    return undefined;
  }
  if (typeof moduleHost.requiredPermissionsFor === 'function') {
    return moduleHost.requiredPermissionsFor(pathname);
  }
  return undefined;
}

export const resolveModuleRequiredPermissions = resolveModuleRequiredPermission;

export function createApiServer(options: ApiServerOptions): Server {
  const trustedProxies =
    options.trustedProxies ?? parseTrustedProxies(process.env.TRUSTED_PROXY_IPS);

  return createServer((request: IncomingMessage, response: ServerResponse) => {
    const requestId = resolveRequestId(request.headers['x-request-id']);
    response.setHeader('x-request-id', requestId);
    applySecurityHeaders(response, options.securityHeaderOptions);

    const url = new URL(request.url ?? '/', 'http://api.local');
    const pathname = normalizeApiPath(url.pathname);

    if (request.method === 'GET' && pathname === '/health') {
      sendJson(response, 200, { status: 'ok' });
      return;
    }
    if (request.method === 'GET' && pathname === '/ready') {
      void options
        .readinessCheck()
        .then((dependencies) => {
          const ready = dependencies.postgres && dependencies.redis;
          sendJson(response, ready ? 200 : 503, {
            status: ready ? 'ready' : 'not_ready',
            dependencies,
          });
        })
        .catch(() => sendJson(response, 503, { status: 'not_ready' }));
      return;
    }

    const rawAccept = request.headers.accept;
    const acceptHeader = Array.isArray(rawAccept) ? rawAccept.join(',') : rawAccept;
    const acceptResult = requireJsonAccept(acceptHeader);
    if (!acceptResult.ok) {
      request.resume();
      sendNotAcceptableError(response);
      return;
    }


    if (
      request.method === 'POST' &&
      (pathname === '/sessions' || pathname === '/sessions/login')
    ) {
      const contentTypeResult = requireJsonContentType(request.headers['content-type']);
      if (!contentTypeResult.ok) {
        request.resume();
        sendUnsupportedMediaTypeError(response);
        return;
      }
      void readJsonBody(request)
        .then(async (body) => {
          const hasDomain = typeof body === 'object' && body !== null && 'domain' in body;
          if (!hasDomain) {
            sendJson(response, 400, { status: 'domain_required' });
            return;
          }

          const domain = (body as { domain?: unknown }).domain;
          if (domain === null || domain === undefined || (typeof domain === 'string' && domain.trim() === '')) {
            sendJson(response, 400, { status: 'domain_required' });
            return;
          }

          const tenantLogin = options.tenantLoginService;
          if (tenantLogin === undefined) {
            sendJson(response, 503, { status: 'authentication_unavailable' });
            return;
          }
          const email = (body as { email?: unknown }).email;
          const password = (body as { password?: unknown }).password;
          if (
            typeof domain !== 'string' ||
            typeof email !== 'string' ||
            typeof password !== 'string'
          ) {
            throw new InvalidCredentialsError();
          }
          const result = await tenantLogin.loginToTenant(
            domain,
            email,
            password,
            sourceAddress(request, trustedProxies),
            requestId,
          );
          if (result.kind === 'mfa_required') {
            sendJson(response, 200, { status: 'mfa_required', challenge: result.challenge });
            return;
          }
          sendJson(response, 200, serializeLogin(result));
        })
        .catch((error: unknown) => {
          if (
            error instanceof UnsupportedMediaTypeError ||
            (error instanceof ValidationError &&
              (error.details as Record<string, unknown> | undefined)?.reason ===
                'unsupported_media_type')
          ) {
            sendUnsupportedMediaTypeError(response);
            return;
          }
          if (
            error instanceof NotAcceptableError ||
            (error instanceof ValidationError &&
              (error.details as Record<string, unknown> | undefined)?.reason === 'not_acceptable')
          ) {
            sendNotAcceptableError(response);
            return;
          }
          if (error instanceof PayloadTooLargeError) {
            sendJson(response, 413, { status: 'payload_too_large' });
            return;
          }
          if (error instanceof DomainRequiredError) {
            sendJson(response, 400, { status: 'domain_required' });
            return;
          }
          if (error instanceof InvalidCredentialsError) {
            sendJson(response, 401, { status: 'invalid_credentials' });
            return;
          }
          sendJson(response, 500, { status: 'internal_error' });
        });
      return;
    }

    if (request.method === 'POST' && pathname === '/sessions/domain') {
      const contentTypeResult = requireJsonContentType(request.headers['content-type']);
      if (!contentTypeResult.ok) {
        request.resume();
        sendUnsupportedMediaTypeError(response);
        return;
      }
      const lookupService = options.tenantDomainLookupService;
      if (lookupService === undefined) {
        sendJson(response, 503, { status: 'authentication_unavailable' });
        return;
      }
      void readJsonBody(request)
        .then(async (body) => {
          const domain =
            typeof body === 'object' && body !== null && 'domain' in body
              ? (body as { domain?: unknown }).domain
              : undefined;
          if (typeof domain !== 'string') {
            throw new TenantNotFoundError();
          }
          return lookupService.lookup(domain, sourceAddress(request, trustedProxies));
        })
        .then((result) =>
          sendJson(response, 200, {
            domain: result.domain,
            tenantName: result.tenantName,
            defaultLocale: result.defaultLocale,
          }),
        )
        .catch((error: unknown) => {
          if (
            error instanceof UnsupportedMediaTypeError ||
            (error instanceof ValidationError &&
              (error.details as Record<string, unknown> | undefined)?.reason ===
                'unsupported_media_type')
          ) {
            sendUnsupportedMediaTypeError(response);
            return;
          }
          if (
            error instanceof NotAcceptableError ||
            (error instanceof ValidationError &&
              (error.details as Record<string, unknown> | undefined)?.reason === 'not_acceptable')
          ) {
            sendNotAcceptableError(response);
            return;
          }
          if (error instanceof PayloadTooLargeError) {
            sendJson(response, 413, { status: 'payload_too_large' });
            return;
          }
          if (error instanceof TenantNotFoundError) {
            sendJson(response, 404, { status: 'tenant_not_found' });
            return;
          }
          sendJson(response, 500, { status: 'internal_error' });
        });
      return;
    }

    if (pathname === '/sessions/mfa') {
      if (request.method !== 'POST') {
        sendJson(response, 405, { status: 'method_not_allowed' });
        return;
      }
      const contentTypeResult = requireJsonContentType(request.headers['content-type']);
      if (!contentTypeResult.ok) {
        request.resume();
        sendUnsupportedMediaTypeError(response);
        return;
      }
      const tenantLogin = options.tenantLoginService;
      const completeMfa = tenantLogin?.completeMfa?.bind(tenantLogin);
      if (completeMfa === undefined) {
        sendJson(response, 503, { status: 'authentication_unavailable' });
        return;
      }
      void readJsonBody(request)
        .then(async (body) => {
          if (
            typeof body !== 'object' ||
            body === null ||
            !('challenge' in body) ||
            !('code' in body)
          ) {
            throw new InvalidCredentialsError();
          }
          const challenge = (body as { challenge?: unknown }).challenge;
          const code = (body as { code?: unknown }).code;
          if (typeof challenge !== 'string' || typeof code !== 'string') {
            throw new InvalidCredentialsError();
          }
          const result = await completeMfa(
            challenge,
            code,
            sourceAddress(request, trustedProxies),
            requestId,
          );
          sendJson(response, 200, serializeLogin(result));
        })
        .catch((error: unknown) => {
          if (
            error instanceof UnsupportedMediaTypeError ||
            (error instanceof ValidationError &&
              (error.details as Record<string, unknown> | undefined)?.reason ===
                'unsupported_media_type')
          ) {
            sendUnsupportedMediaTypeError(response);
            return;
          }
          if (
            error instanceof NotAcceptableError ||
            (error instanceof ValidationError &&
              (error.details as Record<string, unknown> | undefined)?.reason === 'not_acceptable')
          ) {
            sendNotAcceptableError(response);
            return;
          }
          if (error instanceof PayloadTooLargeError) {
            sendJson(response, 413, { status: 'payload_too_large' });
            return;
          }
          sendJson(response, 401, { status: 'invalid_credentials' });
        });
      return;
    }

    const sessions = options.sessionService;
    if (sessions === undefined) {
      sendJson(response, 503, { status: 'authentication_unavailable' });
      return;
    }

    if (request.method === 'POST' && pathname === '/sessions/refresh') {
      const contentTypeResult = requireJsonContentType(request.headers['content-type']);
      if (!contentTypeResult.ok) {
        request.resume();
        sendUnsupportedMediaTypeError(response);
        return;
      }
      void readJsonBody(request)
        .then((body) => {
          const refreshToken =
            typeof body === 'object' && body !== null && 'refresh_token' in body
              ? (body as { refresh_token?: unknown }).refresh_token
              : undefined;
          if (typeof refreshToken !== 'string') throw new Error('refresh_token is required');
          return sessions.refresh(refreshToken, requestId);
        })
        .then((tokens) => sendJson(response, 200, serializeTokens(tokens)))
        .catch((error: unknown) => {
          if (
            error instanceof UnsupportedMediaTypeError ||
            (error instanceof ValidationError &&
              (error.details as Record<string, unknown> | undefined)?.reason ===
                'unsupported_media_type')
          ) {
            sendUnsupportedMediaTypeError(response);
            return;
          }
          if (
            error instanceof NotAcceptableError ||
            (error instanceof ValidationError &&
              (error.details as Record<string, unknown> | undefined)?.reason === 'not_acceptable')
          ) {
            sendNotAcceptableError(response);
            return;
          }
          if (error instanceof PayloadTooLargeError) {
            sendJson(response, 413, { status: 'payload_too_large' });
            return;
          }
          sendJson(response, 401, { status: 'invalid_session' });
        });
      return;
    }

    const accessToken = bearerToken(request);
    if (accessToken === undefined) {
      sendJson(response, 401, { status: 'invalid_session' });
      return;
    }

    void sessions
      .authenticate(accessToken, requestId)
      .then((authenticated) =>
        runWithRequestContext(authenticated.context, async () => {
          try {
            const moduleHost = options.moduleHost;
            if (moduleHost !== undefined && !isBuiltinRoute(pathname) && !pathname.startsWith('/mfa/')) {
              const contentLengthHeader = request.headers['content-length'];
              if (typeof contentLengthHeader === 'string') {
                const contentLength = Number.parseInt(contentLengthHeader, 10);
                if (Number.isSafeInteger(contentLength) && contentLength > MAX_BODY_BYTES) {
                  request.resume();
                  sendJson(response, 413, { status: 'payload_too_large' });
                  return;
                }
              }

              const bodyChunks: Buffer[] = [];
              if (
                request.headers['transfer-encoding'] !== undefined ||
                request.headers['content-length'] !== undefined
              ) {
                let size = 0;
                for await (const chunk of request) {
                  const buf = Buffer.isBuffer(chunk)
                    ? chunk
                    : Buffer.from(chunk as string | Uint8Array);
                  size += buf.byteLength;
                  if (size > MAX_BODY_BYTES) {
                    request.resume();
                    sendJson(response, 413, { status: 'payload_too_large' });
                    return;
                  }
                  bodyChunks.push(buf);
                }
              } else {
                request.resume();
              }
              const requestBodyBuffer = bodyChunks.length > 0 ? Buffer.concat(bodyChunks) : undefined;

              const requiredPermissions =
                typeof moduleHost.requiredPermissionsFor === 'function'
                  ? moduleHost.requiredPermissionsFor(pathname)
                  : resolveModuleRequiredPermission(moduleHost, pathname);

              const deniedSet =
                authenticated.context.deniedPermissions &&
                authenticated.context.deniedPermissions.length > 0
                  ? new Set(authenticated.context.deniedPermissions)
                  : undefined;
              const grantedPermissions: readonly string[] =
                deniedSet !== undefined
                  ? authenticated.context.permissions.filter((p) => !deniedSet.has(p))
                  : (authenticated.context.permissions ?? []);

              const permArg: readonly string[] | string | null | undefined =
                Array.isArray(requiredPermissions) && requiredPermissions.length === 1
                  ? requiredPermissions[0]
                  : requiredPermissions;

              let outcome: ModuleHttpOutcome | undefined;
              if (
                typeof (moduleHost as unknown as Record<string, unknown>).handle === 'function'
              ) {
                const outcomeResult = moduleHost.handle(pathname, permArg, grantedPermissions);
                if (!outcomeResult.ok) {
                  sendJson(response, 404, { status: 'not_found' });
                  return;
                }
                outcome = outcomeResult.value;
              } else if (
                typeof (moduleHost as unknown as Record<string, unknown>).resolveRoute ===
                'function'
              ) {
                const routeRes = (
                  moduleHost as unknown as {
                    resolveRoute: (p: string) => ModuleHttpOutcome | { kind: 'none' };
                  }
                ).resolveRoute(url.pathname);
                if (!routeRes || routeRes.kind === 'none') {
                  sendJson(response, 404, { status: 'not_found' });
                  return;
                }
                outcome = routeRes;
              } else {
                sendJson(response, 404, { status: 'not_found' });
                return;
              }

              if (outcome.kind === 'respond') {
                let reason: string | undefined = undefined;
                if (Object.prototype.hasOwnProperty.call(outcome, 'reason')) {
                  const r = (outcome as Record<string, unknown>).reason;
                  if (typeof r === 'string') reason = r;
                } else if (
                  typeof outcome.body === 'object' &&
                  outcome.body !== null &&
                  Object.prototype.hasOwnProperty.call(outcome.body, 'reason')
                ) {
                  const r = (outcome.body as Record<string, unknown>).reason;
                  if (typeof r === 'string') reason = r;
                }

                if (outcome.statusCode === 503) {
                  console.log(
                    JSON.stringify({
                      level: 'warn',
                      message: 'module_unavailable',
                      ...(reason !== undefined ? { reason } : {}),
                      pathname,
                      request_id: requestId,
                    }),
                  );
                }

                let responseBody: unknown = outcome.body;
                if (
                  typeof responseBody === 'object' &&
                  responseBody !== null &&
                  Object.prototype.hasOwnProperty.call(responseBody, 'reason')
                ) {
                  const { reason: _reason, ...restBody } = responseBody as Record<string, unknown>;
                  responseBody = restBody;
                }

                sendJson(response, outcome.statusCode, responseBody);
                return;
              }

              if (outcome.kind === 'proceed') {
                if (options.moduleAddressResolver !== undefined) {
                  await forwardRequestToModule({
                    request,
                    response,
                    moduleId: outcome.moduleId,
                    rest: outcome.rest,
                    search: url.search,
                    tenantId: authenticated.context.tenantId,
                    userId: authenticated.context.userId,
                    requestId,
                    resolver: options.moduleAddressResolver,
                    timeoutMs: options.moduleDispatchTimeoutMs,
                    fetch: options.moduleFetch,
                    logger: options.moduleLogger,
                    bodyBuffer: requestBodyBuffer,
                  });
                  return;
                }

                if (options.modulesService !== undefined) {
                  const targetAddress = await options.modulesService.resolveServiceUrl(
                    outcome.moduleId,
                  );
                  if (targetAddress) {
                    await forwardRequestToModule({
                      request,
                      response,
                      moduleId: outcome.moduleId,
                      rest: outcome.rest,
                      search: url.search,
                      tenantId: authenticated.context.tenantId,
                      userId: authenticated.context.userId,
                      requestId,
                      resolver: () => targetAddress,
                      timeoutMs: options.moduleDispatchTimeoutMs,
                      fetch: options.moduleFetch,
                      logger: options.moduleLogger,
                      bodyBuffer: requestBodyBuffer,
                    });
                    return;
                  }
                }

                sendJson(response, 200, {
                  status: 'ok',
                  module_id: outcome.moduleId,
                  rest: outcome.rest,
                });
                return;
              }

              sendJson(response, 500, { status: 'internal_error' });
              return;
            }

            if (request.method === 'GET' && pathname === '/context') {
              requirePermission(authenticated.context, PERMISSION_CONTEXT_READ);
              sendJson(response, 200, authenticated.context);
              return;
            }
            if (request.method === 'DELETE' && pathname === '/sessions/current') {
              await sessions.revoke(authenticated);
              response.writeHead(204);
              response.end();
              return;
            }
            if (pathname === '/dashboard' && request.method === 'GET') {
              const dashboard = options.dashboardService;
              if (dashboard === undefined) {
                sendJson(response, 503, { status: 'dashboard_unavailable' });
                return;
              }
              const result = await dashboard.get(parseDashboardQuery(url.searchParams));
              sendJson(response, 200, {
                data: {
                  period: result.period,
                  metrics: result.metrics,
                  series: result.series,
                  branches: {
                    data: result.branches.items,
                    meta: {
                      next_cursor: result.branches.nextCursor,
                      has_more: result.branches.hasMore,
                    },
                  },
                  recent_orders: {
                    data: result.recent_orders.items,
                    meta: {
                      next_cursor: result.recent_orders.nextCursor,
                      has_more: result.recent_orders.hasMore,
                    },
                  },
                },
                meta: { request_id: requestId },
              });
              return;
            }
            const orders = options.ordersService;
            if (pathname === '/orders') {
              if (orders === undefined) {
                sendJson(response, 503, { status: 'orders_unavailable' });
                return;
              }
              if (request.method === 'GET') {
                const page = await orders.list(parseOrderListOptions(url.searchParams));
                sendJson(response, 200, {
                  data: page.items,
                  meta: {
                    request_id: requestId,
                    next_cursor: page.nextCursor,
                    has_more: page.hasMore,
                  },
                });
                return;
              }
              if (request.method === 'POST') {
                assertJsonContentType(request);
                const order = await orders.create(await readJsonBody(request));
                sendJson(response, 201, { data: order, meta: { request_id: requestId } });
                return;
              }
            }
            const orderCommand = orderCommandFromPath(pathname);
            if (orderCommand !== undefined && request.method === 'POST') {
              if (orders === undefined) {
                sendJson(response, 503, { status: 'orders_unavailable' });
                return;
              }
              const contentType = request.headers['content-type'];
              const contentLength = request.headers['content-length'];
              const hasBody =
                contentType !== undefined ||
                (contentLength !== undefined && contentLength !== '0') ||
                request.headers['transfer-encoding'] !== undefined;
              if (hasBody) {
                assertJsonContentType(request);
              }
              const order = await orders.transition(
                orderCommand.orderId,
                commandBody(await readJsonBody(request, true), orderCommand.command),
              );
              sendJson(response, 200, { data: order, meta: { request_id: requestId } });
              return;
            }
            const orderId = orderIdFromPath(pathname);
            if (orderId !== undefined && request.method === 'GET') {
              if (orders === undefined) {
                sendJson(response, 503, { status: 'orders_unavailable' });
                return;
              }
              const order = await orders.get(orderId);
              sendJson(response, 200, { data: order, meta: { request_id: requestId } });
              return;
            }
            const historyTarget = historyTargetFromPath(pathname);
            if (historyTarget !== undefined && request.method === 'GET') {
              const history = options.historyService;
              if (history === undefined) {
                sendJson(response, 503, { status: 'history_unavailable' });
                return;
              }
              const page = await history.list(
                historyTarget.entityType,
                historyTarget.entityId,
                parseHistoryListOptions(url.searchParams),
              );
              sendJson(response, 200, {
                data: page.items,
                meta: {
                  request_id: requestId,
                  next_cursor: page.nextCursor,
                  has_more: page.hasMore,
                },
              });
              return;
            }
            const invites = options.invitesService;
            if (pathname === '/invites') {
              if (invites === undefined) {
                sendJson(response, 503, { status: 'invites_unavailable' });
                return;
              }
              if (request.method === 'GET') {
                const page = await invites.list(parseInviteListOptions(url.searchParams));
                sendJson(response, 200, {
                  data: page.items,
                  meta: {
                    request_id: requestId,
                    next_cursor: page.nextCursor,
                    has_more: page.hasMore,
                  },
                });
                return;
              }
              if (request.method === 'POST') {
                assertJsonContentType(request);
                const body = await readJsonBody(request);
                const invite = await (typeof invites.issue === 'function'
                  ? invites.issue(body)
                  : invites.create!(body));
                sendJson(response, 201, { data: invite, meta: { request_id: requestId } });
                return;
              }
            }
            if (pathname === '/invites/accept') {
              if (invites === undefined) {
                sendJson(response, 503, { status: 'invites_unavailable' });
                return;
              }
              if (request.method === 'POST') {
                assertJsonContentType(request);
                const body = await readJsonBody(request);
                const invite = await (typeof invites.accept === 'function'
                  ? invites.accept(body)
                  : invites.acceptInvite!(body));
                sendJson(response, 200, { data: invite, meta: { request_id: requestId } });
                return;
              }
            }
            const inviteAcceptId = inviteAcceptIdFromPath(pathname);
            if (inviteAcceptId !== undefined && request.method === 'POST') {
              if (invites === undefined) {
                sendJson(response, 503, { status: 'invites_unavailable' });
                return;
              }
              assertJsonContentType(request);
              const body = (await readJsonBody(request)) as Record<string, unknown>;
              const invite = await (typeof invites.accept === 'function'
                ? invites.accept({ ...body, id: inviteAcceptId })
                : invites.acceptInvite!({ ...body, id: inviteAcceptId }));
              sendJson(response, 200, { data: invite, meta: { request_id: requestId } });
              return;
            }
            if (pathname === '/invites/revoke') {
              if (invites === undefined) {
                sendJson(response, 503, { status: 'invites_unavailable' });
                return;
              }
              if (request.method === 'POST') {
                assertJsonContentType(request);
                const body = (await readJsonBody(request, true)) as Record<string, unknown>;
                const invite = await (typeof invites.revoke === 'function'
                  ? invites.revoke(body)
                  : invites.revokeInvite!(body));
                sendJson(response, 200, { data: invite, meta: { request_id: requestId } });
                return;
              }
            }
            const inviteRevokeId = inviteRevokeIdFromPath(pathname);
            if (inviteRevokeId !== undefined && request.method === 'POST') {
              if (invites === undefined) {
                sendJson(response, 503, { status: 'invites_unavailable' });
                return;
              }
              assertJsonContentType(request);
              const body = (await readJsonBody(request, true)) as Record<string, unknown>;
              const invite = await (typeof invites.revoke === 'function'
                ? invites.revoke({ ...body, id: inviteRevokeId })
                : invites.revokeInvite!({ ...body, id: inviteRevokeId }));
              sendJson(response, 200, { data: invite, meta: { request_id: requestId } });
              return;
            }
            const inviteId = inviteIdFromPath(pathname);
            if (inviteId !== undefined && request.method === 'GET') {
              if (invites === undefined) {
                sendJson(response, 503, { status: 'invites_unavailable' });
                return;
              }
              const invite = await invites.get!(inviteId);
              sendJson(response, 200, { data: invite, meta: { request_id: requestId } });
              return;
            }
            const members = options.membersService;
            if (pathname === '/members') {
              if (members === undefined) {
                sendJson(response, 503, { status: 'members_unavailable' });
                return;
              }
              if (request.method === 'GET') {
                requirePermission(authenticated.context, READ_MEMBERS);
                const page = await members.list(parseMemberListOptions(url.searchParams));
                sendJson(response, 200, {
                  data: page.items,
                  meta: {
                    request_id: requestId,
                    next_cursor: page.nextCursor,
                    has_more: page.hasMore,
                  },
                });
                return;
              }
            }
            if (pathname === '/members/role') {
              if (members === undefined) {
                sendJson(response, 503, { status: 'members_unavailable' });
                return;
              }
              if (request.method === 'POST') {
                requirePermission(authenticated.context, WRITE_MEMBERS);
                assertJsonContentType(request);
                const body = (await readJsonBody(request)) as Record<string, unknown>;
                const member = await (typeof members.assignRole === 'function'
                  ? members.assignRole(body)
                  : members.changeRole!(body));
                sendJson(response, 200, { data: member, meta: { request_id: requestId } });
                return;
              }
            }
            const memberRoleId = memberRoleIdFromPath(pathname);
            if (
              memberRoleId !== undefined &&
              (request.method === 'POST' || request.method === 'PATCH')
            ) {
              if (members === undefined) {
                sendJson(response, 503, { status: 'members_unavailable' });
                return;
              }
              requirePermission(authenticated.context, WRITE_MEMBERS);
              assertJsonContentType(request);
              const body = (await readJsonBody(request)) as Record<string, unknown>;
              const member = await (typeof members.assignRole === 'function'
                ? members.assignRole(memberRoleId, body)
                : members.changeRole!(memberRoleId, body));
              sendJson(response, 200, { data: member, meta: { request_id: requestId } });
              return;
            }
            if (pathname === '/members/remove') {
              if (members === undefined) {
                sendJson(response, 503, { status: 'members_unavailable' });
                return;
              }
              if (request.method === 'POST') {
                requirePermission(authenticated.context, WRITE_MEMBERS);
                assertJsonContentType(request);
                const body = (await readJsonBody(request, true)) as Record<string, unknown>;
                const result = await (typeof members.removeMember === 'function'
                  ? members.removeMember(body)
                  : members.remove!(body));
                sendJson(response, 200, { data: result, meta: { request_id: requestId } });
                return;
              }
            }
            const memberRemoveId = memberRemoveIdFromPath(pathname);
            if (memberRemoveId !== undefined && request.method === 'POST') {
              if (members === undefined) {
                sendJson(response, 503, { status: 'members_unavailable' });
                return;
              }
              requirePermission(authenticated.context, WRITE_MEMBERS);
              assertJsonContentType(request);
              const body = (await readJsonBody(request, true)) as Record<string, unknown>;
              const result = await (typeof members.removeMember === 'function'
                ? members.removeMember(memberRemoveId, body)
                : members.remove!(memberRemoveId, body));
              sendJson(response, 200, { data: result, meta: { request_id: requestId } });
              return;
            }
            const memberId = memberIdFromPath(pathname);
            if (memberId !== undefined) {
              if (members === undefined) {
                sendJson(response, 503, { status: 'members_unavailable' });
                return;
              }
              if (request.method === 'GET') {
                requirePermission(authenticated.context, READ_MEMBERS);
                const member = await (typeof members.get === 'function'
                  ? members.get(memberId)
                  : members.getMember!(memberId));
                sendJson(response, 200, { data: member, meta: { request_id: requestId } });
                return;
              }
              if (request.method === 'PATCH') {
                requirePermission(authenticated.context, WRITE_MEMBERS);
                assertJsonContentType(request);
                const body = (await readJsonBody(request)) as Record<string, unknown>;
                const member = await (typeof members.assignRole === 'function'
                  ? members.assignRole(memberId, body)
                  : members.changeRole!(memberId, body));
                sendJson(response, 200, { data: member, meta: { request_id: requestId } });
                return;
              }
              if (request.method === 'DELETE') {
                requirePermission(authenticated.context, WRITE_MEMBERS);
                const result = await (typeof members.removeMember === 'function'
                  ? members.removeMember(memberId)
                  : members.remove!(memberId));
                sendJson(response, 200, { data: result, meta: { request_id: requestId } });
                return;
              }
            }
            const roles = options.rolesService;
            if (pathname === '/roles') {
              if (roles === undefined) {
                sendJson(response, 503, { status: 'roles_unavailable' });
                return;
              }
              if (request.method === 'GET') {
                requirePermission(authenticated.context, READ_ROLES);
                const page = await roles.list(parseRoleListOptions(url.searchParams));
                sendJson(response, 200, {
                  data: page.items,
                  meta: {
                    request_id: requestId,
                    next_cursor: page.nextCursor,
                    has_more: page.hasMore,
                  },
                });
                return;
              }
              if (request.method === 'POST') {
                requirePermission(authenticated.context, WRITE_ROLES);
                assertJsonContentType(request);
                const body = (await readJsonBody(request)) as Record<string, unknown>;
                const role = await roles.create(body);
                sendJson(response, 201, { data: role, meta: { request_id: requestId } });
                return;
              }
            }
            const roleId = roleIdFromPath(pathname);
            if (roleId !== undefined) {
              if (roles === undefined) {
                sendJson(response, 503, { status: 'roles_unavailable' });
                return;
              }
              if (request.method === 'GET') {
                requirePermission(authenticated.context, READ_ROLES);
                const role = await roles.get(roleId);
                sendJson(response, 200, { data: role, meta: { request_id: requestId } });
                return;
              }
              if (request.method === 'PATCH') {
                requirePermission(authenticated.context, WRITE_ROLES);
                assertJsonContentType(request);
                const body = (await readJsonBody(request)) as Record<string, unknown>;
                const role = await roles.update(roleId, body);
                sendJson(response, 200, { data: role, meta: { request_id: requestId } });
                return;
              }
              if (request.method === 'DELETE') {
                requirePermission(authenticated.context, WRITE_ROLES);
                const role = await roles.remove(roleId);
                sendJson(response, 200, { data: role, meta: { request_id: requestId } });
                return;
              }
            }
            const entityRecords = options.entityRecordsService;
            if (pathname === '/entity-records') {
              if (entityRecords === undefined) {
                sendJson(response, 503, { status: 'entity_records_unavailable' });
                return;
              }
              if (request.method === 'GET') {
                requirePermission(authenticated.context, READ_ENTITY_RECORDS);
                const page = await (typeof entityRecords.list === 'function'
                  ? entityRecords.list(parseEntityRecordListOptions(url.searchParams))
                  : entityRecords.listEntityRecords!(parseEntityRecordListOptions(url.searchParams)));
                const pageWithTotal = page as unknown as { total?: number; totalCount?: number };
                const totalVal = pageWithTotal.total ?? pageWithTotal.totalCount;
                sendJson(response, 200, {
                  data: page.items,
                  meta: {
                    request_id: requestId,
                    next_cursor: page.nextCursor,
                    has_more: page.hasMore,
                    ...(totalVal !== undefined ? { total: totalVal, total_count: totalVal } : {}),
                  },
                  ...(totalVal !== undefined ? { total: totalVal, total_count: totalVal } : {}),
                });
                return;
              }
              if (request.method === 'POST') {
                requirePermission(authenticated.context, WRITE_ENTITY_RECORDS);
                assertJsonContentType(request);
                const body = (await readJsonBody(request)) as Record<string, unknown>;
                const record = await (typeof entityRecords.create === 'function'
                  ? entityRecords.create(body)
                  : entityRecords.createEntityRecord!(body));
                sendJson(response, 201, { data: record, meta: { request_id: requestId } });
                return;
              }
              if (request.method === 'DELETE') {
                requirePermission(authenticated.context, WRITE_ENTITY_RECORDS);
                const body = await readDeleteJsonBody(request);
                if (body === undefined) {
                  sendJson(response, 400, { status: 'invalid_body' });
                  return;
                }
                const bodyId = typeof body.id === 'string' ? body.id.trim() : '';
                const bodyEntityTypeId =
                  typeof body.entity_type_id === 'string' ? body.entity_type_id.trim() : '';
                const recordId = (url.searchParams.get('id') ?? '').trim() || bodyId;
                const entityTypeId =
                  (url.searchParams.get('entity_type_id') ?? '').trim() || bodyEntityTypeId;

                if (!recordId || !entityTypeId) {
                  sendJson(response, 400, {
                    status: 'invalid_request',
                    reason: !entityTypeId ? 'entity_type_id_required' : 'id_required',
                  });
                  return;
                }

                const result = await entityRecords.delete(entityTypeId, recordId);
                sendJson(response, 200, { data: result, meta: { request_id: requestId } });
                return;
              }
            }
            const recordPath = entityRecordPathIds(pathname);
            if (recordPath !== undefined) {
              if (entityRecords === undefined) {
                sendJson(response, 503, { status: 'entity_records_unavailable' });
                return;
              }
              const entityTypeId =
                recordPath.entityTypeId ??
                url.searchParams.get('entity_type_id') ??
                '';
              if (request.method === 'GET') {
                requirePermission(authenticated.context, READ_ENTITY_RECORDS);
                const record = await (typeof entityRecords.get === 'function'
                  ? entityRecords.get(entityTypeId, recordPath.recordId)
                  : entityRecords.getEntityRecord!(entityTypeId, recordPath.recordId));
                sendJson(response, 200, { data: record, meta: { request_id: requestId } });
                return;
              }
              if (request.method === 'PATCH' || request.method === 'PUT') {
                requirePermission(authenticated.context, WRITE_ENTITY_RECORDS);
                assertJsonContentType(request);
                const body = (await readJsonBody(request)) as Record<string, unknown>;
                const targetEntityTypeId =
                  entityTypeId ||
                  (body.entity_type_id as string) ||
                  (body.entityTypeId as string) ||
                  '';
                const record = await (typeof entityRecords.update === 'function'
                  ? entityRecords.update(targetEntityTypeId, recordPath.recordId, body)
                  : entityRecords.updateEntityRecord!(targetEntityTypeId, recordPath.recordId, body));
                sendJson(response, 200, { data: record, meta: { request_id: requestId } });
                return;
              }
              if (request.method === 'DELETE') {
                requirePermission(authenticated.context, WRITE_ENTITY_RECORDS);
                const body = await readDeleteJsonBody(request);
                if (body === undefined) {
                  sendJson(response, 400, { status: 'invalid_body' });
                  return;
                }
                const bodyEntityTypeId =
                  typeof body.entity_type_id === 'string' ? body.entity_type_id.trim() : '';
                const targetEntityTypeId =
                  (entityTypeId ? entityTypeId.trim() : '') ||
                  bodyEntityTypeId ||
                  '';
                const recordId = recordPath.recordId.trim();

                if (!recordId || !targetEntityTypeId) {
                  sendJson(response, 400, {
                    status: 'invalid_request',
                    reason: !targetEntityTypeId ? 'entity_type_id_required' : 'id_required',
                  });
                  return;
                }

                const result = await entityRecords.delete(targetEntityTypeId, recordId);
                sendJson(response, 200, { data: result, meta: { request_id: requestId } });
                return;
              }
            }
            const entityTypes = options.entityTypesService;
            if (pathname === '/entity-types') {
              if (entityTypes === undefined) {
                sendJson(response, 503, { status: 'entity_types_unavailable' });
                return;
              }
              if (request.method === 'GET') {
                requirePermission(authenticated.context, READ_ENTITY_TYPES);
                const isSystemParam = url.searchParams.get('is_system') ?? url.searchParams.get('isSystem');
                const listOptions = {
                  ...(url.searchParams.get('slug') ? { slug: url.searchParams.get('slug')! } : {}),
                  ...(isSystemParam !== null ? { isSystem: isSystemParam === 'true' } : {}),
                  ...(url.searchParams.get('limit') ? { limit: Number.parseInt(url.searchParams.get('limit')!, 10) } : {}),
                  ...(url.searchParams.get('offset') ? { offset: Number.parseInt(url.searchParams.get('offset')!, 10) } : {}),
                };
                const items = await (typeof entityTypes.list === 'function'
                  ? entityTypes.list(listOptions)
                  : entityTypes.listEntityTypes!(listOptions));
                sendJson(response, 200, {
                  data: items,
                  meta: { request_id: requestId },
                });
                return;
              }
              if (request.method === 'POST') {
                requireTenantOwner(authenticated.context);
                assertJsonContentType(request);
                const body = (await readJsonBody(request)) as Record<string, unknown>;
                if (!body || typeof body !== 'object' || Array.isArray(body)) {
                  sendJson(response, 400, { error: { reason: 'invalid_body' } });
                  return;
                }
                if (typeof body.slug !== 'string' || !ENTITY_TYPE_SLUG_REGEX.test(body.slug)) {
                  sendJson(response, 400, { error: { reason: 'invalid_slug' } });
                  return;
                }
                if (typeof body.name !== 'string' || body.name.trim().length === 0) {
                  sendJson(response, 400, { error: { reason: 'invalid_name' } });
                  return;
                }
                try {
                  const item = await entityTypes.create({
                    slug: body.slug,
                    name: body.name,
                  });
                  sendJson(response, 201, {
                    data: item,
                    meta: { request_id: requestId },
                  });
                  return;
                } catch (error: unknown) {
                  if (
                    error instanceof SlugTakenError ||
                    (error instanceof ConflictError &&
                      (error.details as Record<string, unknown> | undefined)?.reason === 'slug_taken') ||
                    isUniqueViolation(error)
                  ) {
                    sendJson(response, 409, { error: { reason: 'slug_taken' } });
                    return;
                  }
                  if (error instanceof ValidationError) {
                    const field = (error.details as Record<string, unknown> | undefined)?.field;
                    if (field === 'slug') {
                      sendJson(response, 400, { error: { reason: 'invalid_slug' } });
                      return;
                    }
                    if (field === 'name') {
                      sendJson(response, 400, { error: { reason: 'invalid_name' } });
                      return;
                    }
                  }
                  throw error;
                }
              }
            }
            if (pathname === '/entity-types/seed' && request.method === 'POST') {
              if (entityTypes === undefined || typeof entityTypes.seedBaseDirectories !== 'function') {
                sendJson(response, 503, { status: 'entity_types_unavailable' });
                return;
              }
              requireTenantOwner(authenticated.context);
              const result = await entityTypes.seedBaseDirectories();
              sendJson(response, 200, {
                data: result,
                meta: { request_id: requestId },
              });
              return;
            }
            const entityTypeId = entityTypePathId(pathname);
            if (entityTypeId !== undefined) {
              if (entityTypes === undefined) {
                sendJson(response, 503, { status: 'entity_types_unavailable' });
                return;
              }
              if (request.method === 'GET') {
                requirePermission(authenticated.context, READ_ENTITY_TYPES);
                const item = await (typeof entityTypes.get === 'function'
                  ? entityTypes.get(entityTypeId)
                  : entityTypes.getEntityType!(entityTypeId));
                sendJson(response, 200, { data: item, meta: { request_id: requestId } });
                return;
              }
            }
            const fieldDefinitions = options.fieldDefinitionsService;
            if (pathname === '/field-definitions') {
              if (fieldDefinitions === undefined) {
                sendJson(response, 503, { status: 'field_definitions_unavailable' });
                return;
              }
              if (request.method === 'GET') {
                requirePermission(authenticated.context, READ_FIELD_DEFINITIONS);
                const entityTypeIdParam =
                  url.searchParams.get('entity_type_id') ??
                  url.searchParams.get('entityTypeId') ??
                  '';
                const listOptions = {
                  entityTypeId: entityTypeIdParam,
                  ...(url.searchParams.get('key') ? { key: url.searchParams.get('key')! } : {}),
                  ...(url.searchParams.get('limit') ? { limit: Number.parseInt(url.searchParams.get('limit')!, 10) } : {}),
                  ...(url.searchParams.get('offset') ? { offset: Number.parseInt(url.searchParams.get('offset')!, 10) } : {}),
                };
                const items = await (typeof fieldDefinitions.list === 'function'
                  ? fieldDefinitions.list(listOptions)
                  : fieldDefinitions.listFieldDefinitions!(listOptions));
                sendJson(response, 200, {
                  data: items,
                  meta: { request_id: requestId },
                });
                return;
              }
              if (request.method === 'POST') {
                requirePermission(authenticated.context, WRITE_FIELD_DEFINITIONS);
                assertJsonContentType(request);
                const body = (await readJsonBody(request)) as Record<string, unknown>;
                const item = await (typeof fieldDefinitions.create === 'function'
                  ? fieldDefinitions.create(body)
                  : fieldDefinitions.createFieldDefinition!(body));
                sendJson(response, 201, { data: item, meta: { request_id: requestId } });
                return;
              }
            }
            const fieldDefPath = fieldDefinitionPathIds(pathname);
            if (fieldDefPath !== undefined) {
              if (fieldDefinitions === undefined) {
                sendJson(response, 503, { status: 'field_definitions_unavailable' });
                return;
              }
              const entityTypeIdFromQuery =
                fieldDefPath.entityTypeId ??
                url.searchParams.get('entity_type_id') ??
                url.searchParams.get('entityTypeId') ??
                '';
              if (request.method === 'GET') {
                requirePermission(authenticated.context, READ_FIELD_DEFINITIONS);
                const item = await (typeof fieldDefinitions.get === 'function'
                  ? fieldDefinitions.get(entityTypeIdFromQuery, fieldDefPath.fieldDefinitionId)
                  : fieldDefinitions.getFieldDefinition!(entityTypeIdFromQuery, fieldDefPath.fieldDefinitionId));
                sendJson(response, 200, { data: item, meta: { request_id: requestId } });
                return;
              }
              if (request.method === 'PATCH' || request.method === 'PUT') {
                requirePermission(authenticated.context, WRITE_FIELD_DEFINITIONS);
                assertJsonContentType(request);
                const body = (await readJsonBody(request)) as Record<string, unknown>;
                const targetEntityTypeId =
                  entityTypeIdFromQuery ||
                  (body.entity_type_id as string) ||
                  (body.entityTypeId as string) ||
                  '';
                const item = await (typeof fieldDefinitions.update === 'function'
                  ? fieldDefinitions.update(targetEntityTypeId, fieldDefPath.fieldDefinitionId, body)
                  : fieldDefinitions.updateFieldDefinition!(targetEntityTypeId, fieldDefPath.fieldDefinitionId, body));
                sendJson(response, 200, { data: item, meta: { request_id: requestId } });
                return;
              }
            }
            const moduleSettings = options.moduleSettingsService;
            const settingsPath = moduleSettingsPath(pathname);
            if (pathname === '/module-settings' || pathname.startsWith('/module-settings/')) {
              if (moduleSettings === undefined) {
                sendJson(response, 503, { status: 'module_settings_unavailable' });
                return;
              }
              if (settingsPath !== undefined) {
                const { moduleId, action } = settingsPath;
                if (action === 'schema') {
                  if (request.method === 'GET') {
                    requirePermission(authenticated.context, READ_MODULE_SETTINGS);
                    const schema = await moduleSettings.getSchema(moduleId);
                    sendJson(response, 200, { data: schema, meta: { request_id: requestId } });
                    return;
                  }
                } else if (action === 'reset') {
                  if (request.method === 'POST' || request.method === 'DELETE') {
                    requirePermission(authenticated.context, WRITE_MODULE_SETTINGS);
                    const values = await moduleSettings.resetValues(moduleId);
                    sendJson(response, 200, { data: values, meta: { request_id: requestId } });
                    return;
                  }
                } else {
                  if (request.method === 'GET') {
                    requirePermission(authenticated.context, READ_MODULE_SETTINGS);
                    const values = await moduleSettings.getValues(moduleId);
                    sendJson(response, 200, { data: values, meta: { request_id: requestId } });
                    return;
                  }
                  if (request.method === 'POST' || request.method === 'PUT' || request.method === 'PATCH') {
                    requirePermission(authenticated.context, WRITE_MODULE_SETTINGS);
                    assertJsonContentType(request);
                    const body = (await readJsonBody(request)) as Record<string, unknown>;
                    const payload =
                      body && typeof body === 'object' && 'values' in body && body.values !== undefined
                        ? body.values
                        : body;
                    const values = await moduleSettings.saveValues(moduleId, payload);
                    sendJson(response, 200, { data: values, meta: { request_id: requestId } });
                    return;
                  }
                  if (request.method === 'DELETE') {
                    requirePermission(authenticated.context, WRITE_MODULE_SETTINGS);
                    const values = await moduleSettings.resetValues(moduleId);
                    sendJson(response, 200, { data: values, meta: { request_id: requestId } });
                    return;
                  }
                }
              }
            }
            const modules = options.modulesService;
            if (pathname === '/modules' || pathname.startsWith('/modules/')) {
              if (modules === undefined) {
                sendJson(response, 503, { status: 'modules_unavailable' });
                return;
              }

              if (pathname === '/modules') {
                if (request.method === 'GET') {
                  requireSettingsRead(authenticated.context);
                  const items = await modules.list();
                  sendJson(response, 200, {
                    data: items,
                    meta: {
                      request_id: requestId,
                      next_cursor: null,
                      has_more: false,
                    },
                  });
                  return;
                }
                if (request.method === 'POST') {
                  requireTenantOwner(authenticated.context);
                  assertJsonContentType(request);
                  try {
                    const body = (await readJsonBody(request)) as Record<string, unknown>;
                    const record = await modules.install(body as unknown as InstallModuleInput);
                    sendJson(response, 201, { data: record, meta: { request_id: requestId } });
                    return;
                  } catch (err: unknown) {
                    if (err instanceof ModuleInstallConflictError) {
                      sendJson(response, 409, {
                        error: {
                          reason: 'install_conflicts',
                          conflicts: err.conflicts,
                        },
                      });
                      return;
                    }
                    if (err instanceof ModuleInvalidInputError) {
                      sendJson(response, 400, { status: 'invalid_body' });
                      return;
                    }
                    throw err;
                  }
                }
              }

              if (pathname === '/modules/state' && request.method === 'POST') {
                requireTenantOwner(authenticated.context);
                assertJsonContentType(request);
                try {
                  const body = (await readJsonBody(request)) as Record<string, unknown>;
                  const record = await modules.setState(body as unknown as SetModuleStateInput);
                  sendJson(response, 200, { data: record, meta: { request_id: requestId } });
                  return;
                } catch (err: unknown) {
                  if (err instanceof ModuleInvalidInputError) {
                    sendJson(response, 400, { status: 'invalid_body' });
                    return;
                  }
                  throw err;
                }
              }

              if (pathname === '/modules/remove' && request.method === 'POST') {
                requireTenantOwner(authenticated.context);
                assertJsonContentType(request);
                try {
                  const body = (await readJsonBody(request)) as Record<string, unknown>;
                  const record = await modules.remove(body as unknown as RemoveModuleInput);
                  sendJson(response, 200, { data: record, meta: { request_id: requestId } });
                  return;
                } catch (err: unknown) {
                  if (err instanceof ModuleInvalidInputError) {
                    sendJson(response, 400, { status: 'invalid_body' });
                    return;
                  }
                  throw err;
                }
              }
            }
            const contacts = options.contactsService;
            if (pathname === '/contacts') {
              if (contacts === undefined) {
                sendJson(response, 503, { status: 'contacts_unavailable' });
                return;
              }
              if (request.method === 'GET') {
                const page = await contacts.list(parseContactListOptions(url.searchParams));
                sendJson(response, 200, {
                  data: page.items,
                  meta: {
                    request_id: requestId,
                    next_cursor: page.nextCursor,
                    has_more: page.hasMore,
                  },
                });
                return;
              }
              if (request.method === 'POST') {
                assertJsonContentType(request);
                const contact = await contacts.create(await readJsonBody(request));
                sendJson(response, 201, { data: contact, meta: { request_id: requestId } });
                return;
              }
            }
            const contactId = contactIdFromPath(pathname);
            if (contactId !== undefined) {
              if (contacts === undefined) {
                sendJson(response, 503, { status: 'contacts_unavailable' });
                return;
              }
              if (request.method === 'GET') {
                const contact = await contacts.get(contactId);
                sendJson(response, 200, { data: contact, meta: { request_id: requestId } });
                return;
              }
              if (request.method === 'PATCH') {
                assertJsonContentType(request);
                const contact = await contacts.update(contactId, await readJsonBody(request));
                sendJson(response, 200, { data: contact, meta: { request_id: requestId } });
                return;
              }
              if (request.method === 'DELETE') {
                await contacts.delete(contactId);
                response.writeHead(204);
                response.end();
                return;
              }
            }
            const companies = options.companiesService;
            if (pathname === '/companies') {
              if (companies === undefined) {
                sendJson(response, 503, { status: 'companies_unavailable' });
                return;
              }
              if (request.method === 'GET') {
                const page = await companies.list(parseCompanyListOptions(url.searchParams));
                sendJson(response, 200, {
                  data: page.items,
                  meta: {
                    request_id: requestId,
                    next_cursor: page.nextCursor,
                    has_more: page.hasMore,
                  },
                });
                return;
              }
              if (request.method === 'POST') {
                assertJsonContentType(request);
                const company = await companies.create(await readJsonBody(request));
                sendJson(response, 201, { data: company, meta: { request_id: requestId } });
                return;
              }
            }
            const contactsCompanyId = companyContactsIdFromPath(pathname);
            if (contactsCompanyId !== undefined && request.method === 'GET') {
              if (contacts === undefined) {
                sendJson(response, 503, { status: 'contacts_unavailable' });
                return;
              }
              const page = await contacts.listForCompany(
                contactsCompanyId,
                parseContactListOptions(url.searchParams),
              );
              sendJson(response, 200, {
                data: page.items,
                meta: {
                  request_id: requestId,
                  next_cursor: page.nextCursor,
                  has_more: page.hasMore,
                },
              });
              return;
            }
            const companyId = companyIdFromPath(pathname);
            if (companyId !== undefined) {
              if (companies === undefined) {
                sendJson(response, 503, { status: 'companies_unavailable' });
                return;
              }
              if (request.method === 'GET') {
                const company = await companies.get(companyId);
                sendJson(response, 200, { data: company, meta: { request_id: requestId } });
                return;
              }
              if (request.method === 'PATCH') {
                assertJsonContentType(request);
                const company = await companies.update(companyId, await readJsonBody(request));
                sendJson(response, 200, { data: company, meta: { request_id: requestId } });
                return;
              }
              if (request.method === 'DELETE') {
                await companies.delete(companyId);
                response.writeHead(204);
                response.end();
                return;
              }
            }
            if (pathname === '/mfa/enrollment') {
              if (request.method !== 'POST') {
                sendJson(response, 404, { status: 'not_found' });
                return;
              }
              const mfaEnrollment = options.mfaEnrollmentService;
              if (mfaEnrollment === undefined) {
                sendJson(response, 503, { status: 'authentication_unavailable' });
                return;
              }
              const contentType = request.headers['content-type'];
              const contentLength = request.headers['content-length'];
              const hasBody =
                contentType !== undefined ||
                (contentLength !== undefined && contentLength !== '0') ||
                request.headers['transfer-encoding'] !== undefined;
              if (hasBody) {
                assertJsonContentType(request);
                await readJsonBody(request, true);
              }
              const result = await mfaEnrollment.start(
                authenticated.context.tenantId,
                authenticated.context.userId,
              );
              sendJson(response, 200, { secret: result.secret });
              return;
            }

            if (pathname === '/mfa/enrollment/confirm') {
              if (request.method !== 'POST') {
                sendJson(response, 404, { status: 'not_found' });
                return;
              }
              const mfaEnrollment = options.mfaEnrollmentService;
              if (mfaEnrollment === undefined) {
                sendJson(response, 503, { status: 'authentication_unavailable' });
                return;
              }
              assertJsonContentType(request);
              const body = await readJsonBody(request, true);
              const code =
                typeof body === 'object' && body !== null && 'code' in body
                  ? (body as { code?: unknown }).code
                  : undefined;
              const result = await mfaEnrollment.confirm(
                authenticated.context.tenantId,
                authenticated.context.userId,
                code,
              );
              if (!result.ok) {
                const reason = (result.error.details as Record<string, unknown> | undefined)?.reason;
                if (reason === 'not_started' || reason === 'already_confirmed') {
                  sendJson(response, 409, { status: reason });
                  return;
                }
                sendJson(response, 401, { status: 'invalid_code' });
                return;
              }
              sendJson(response, 200, { status: 'confirmed' });
              return;
            }
            sendJson(response, 404, { status: 'not_found' });
          } catch (error: unknown) {
            sendAuthenticatedError(response, error);
          }
        }),
      )
      .catch(() => sendJson(response, 401, { status: 'invalid_session' }));
  });
}

export async function startApi(): Promise<void> {
  const moduleHost = resolveModuleHostFromEnvironment();

  const databaseUrl = process.env.DATABASE_URL;
  const signingSecret = process.env.SESSION_SIGNING_SECRET;
  const contactCursorSecret = process.env.CONTACT_CURSOR_SECRET;
  const companyCursorSecret = process.env.COMPANY_CURSOR_SECRET;
  const dashboardCursorSecret = process.env.DASHBOARD_CURSOR_SECRET;
  const orderCursorSecret = process.env.ORDER_CURSOR_SECRET;
  const historyCursorSecret = process.env.HISTORY_CURSOR_SECRET;
  if (databaseUrl === undefined || databaseUrl === '') throw new Error('DATABASE_URL is required');
  if (signingSecret === undefined || signingSecret === '') {
    throw new Error('SESSION_SIGNING_SECRET is required');
  }
  if (contactCursorSecret === undefined || contactCursorSecret === '') {
    throw new Error('CONTACT_CURSOR_SECRET is required');
  }
  if (companyCursorSecret === undefined || companyCursorSecret === '') {
    throw new Error('COMPANY_CURSOR_SECRET is required');
  }
  if (dashboardCursorSecret === undefined || dashboardCursorSecret === '') {
    throw new Error('DASHBOARD_CURSOR_SECRET is required');
  }
  if (orderCursorSecret === undefined || orderCursorSecret === '') {
    throw new Error('ORDER_CURSOR_SECRET is required');
  }
  if (historyCursorSecret === undefined || historyCursorSecret === '') {
    throw new Error('HISTORY_CURSOR_SECRET is required');
  }
  const mfaSecretEncryptionKey = process.env.MFA_SECRET_ENCRYPTION_KEY;
  if (mfaSecretEncryptionKey === undefined || mfaSecretEncryptionKey === '') {
    throw new Error('MFA_SECRET_ENCRYPTION_KEY is required');
  }

  const pool = createDatabasePool(databaseUrl);
  const readinessCheck = createReadinessChecker({
    pool,
    redisHost: process.env.REDIS_HOST ?? 'redis',
    redisPort: Number.parseInt(process.env.REDIS_PORT ?? '6379', 10),
  });
  const authOptions = passwordAuthenticationOptionsFromEnvironment();
  const sessionService = new SessionService(new ApplicationTransaction(pool), signingSecret);
  const mfaSecretStore = new MfaSecretStore(
    new ApplicationTransaction(pool),
    mfaSecretEncryptionKey,
  );
  const mfaEnrollmentService = new MfaEnrollmentService(mfaSecretStore);
  const loginChallengeService = new LoginChallengeService(pool, {
    mfaSecretStore,
  });
  const loginService = new PasswordAuthenticationService(
    pool,
    {
      sessionService,
      loginChallengeService,
      mfaSecretStore,
      options: authOptions,
    },
  );
  const tenantDomainLookupService = new TenantDomainLookupService(
    pool,
    tenantDomainLookupOptionsFromEnvironment(),
  );
  const contactsService = new ContactsService(
    new ApplicationTransaction(pool),
    contactCursorSecret,
  );
  const companiesService = new CompaniesService(
    new ApplicationTransaction(pool),
    companyCursorSecret,
  );
  const dashboardService = new DashboardService(
    new ApplicationTransaction(pool),
    dashboardCursorSecret,
    dashboardOptionsFromEnvironment(),
  );
  const ordersService = new OrdersService(new ApplicationTransaction(pool), orderCursorSecret);
  const historyService = new HistoryService(new ApplicationTransaction(pool), historyCursorSecret);
  const inviteCursorSecret = process.env.INVITE_CURSOR_SECRET ?? companyCursorSecret;
  const invitesService = new InvitesService(
    new ApplicationTransaction(pool),
    inviteCursorSecret,
  );
  const memberCursorSecret = process.env.MEMBER_CURSOR_SECRET ?? inviteCursorSecret;
  const membersService = new MembersService(
    new ApplicationTransaction(pool),
    memberCursorSecret,
  );
  const rolesService = new RolesService(
    new ApplicationTransaction(pool),
    process.env.ROLE_CURSOR_SECRET ?? memberCursorSecret,
  );
  const entityRecordCursorSecret =
    process.env.ENTITY_RECORD_CURSOR_SECRET ?? memberCursorSecret;
  const entityRecordsService = new EntityRecordsService(
    new ApplicationTransaction(pool),
    entityRecordCursorSecret,
  );
  const entityTypesService = new EntityTypesService(new ApplicationTransaction(pool));
  const fieldDefinitionsService = new FieldDefinitionsService(new ApplicationTransaction(pool));
  const moduleSettingsService = new ModuleSettingsService(
    new ApplicationTransaction(pool),
    ...(moduleHost !== undefined ? [moduleHost] : []),
  );
  const modulesService = new ModulesService(new ApplicationTransaction(pool));
  const server = createApiServer({
    readinessCheck,
    sessionService,
    loginService,
    tenantLoginService: loginService,
    loginChallengeService,
    tenantDomainLookupService,
    mfaSecretStore,
    mfaEnrollmentService,
    contactsService,
    companiesService,
    invitesService,
    membersService,
    rolesService,
    entityRecordsService,
    entityTypesService,
    fieldDefinitionsService,
    moduleSettingsService,
    modulesService,
    dashboardService,
    ordersService,
    historyService,
    ...(moduleHost !== undefined ? { moduleHost } : {}),
  });
  const port = Number.parseInt(process.env.PORT ?? '3000', 10);
  const host = process.env.HOST ?? '0.0.0.0';
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  const shutdown = (): void => {
    server.close(() => void pool.end());
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
  console.log(JSON.stringify({ level: 'info', message: 'api_started', host, port }));
}
