/**
 * @krona/core (browser entry point)
 * Browser-safe kernel utilities: Result, domain errors, identifier slugification.
 * Server-only modules (crypto, signing, outbox, etc.) stay on the Node entry.
 */

export const KRONA_CORE_VERSION = '0.1.0';
export const KRONA_PLATFORM_NAME = 'Business Platform';

export {
  ok,
  err,
  isOk,
  isErr,
  map,
  mapErr,
  flatMap,
  unwrap,
  unwrapOr,
  type Ok,
  type Err,
  type Result,
} from './result.js';

export {
  collectResults,
  partitionResults,
} from './result-collect.js';

export {
  DomainError,
  ValidationError,
  NotFoundError,
  ConflictError,
  ForbiddenError,
  type DomainErrorCode,
  type DomainErrorDetails,
} from './errors.js';

export {
  IDENTIFIER_MAX_LENGTH,
  slugifyIdentifier,
  uniqueIdentifier,
} from './slugify-identifier.js';

export {
  KRONA_FIELD_TYPES,
  type FieldType,
} from './field-coerce.js';

export {
  CURRENCY_MINOR_UNITS,
  isKnownCurrency,
  getCurrencyDecimals,
} from './currency-registry.js';
