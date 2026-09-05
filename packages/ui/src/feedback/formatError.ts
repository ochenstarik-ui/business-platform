import { localizeError, t } from '@krona/config/i18n';

/**
 * Extracts a safe machine code from an error or unknown input.
 */
export function extractErrorCode(error: unknown): string | null {
  if (typeof error === 'string' && error.trim() !== '') {
    return error.trim();
  }
  if (error && typeof error === 'object') {
    const errObj = error as Record<string, unknown>;
    if (typeof errObj['code'] === 'string' && errObj['code'].trim() !== '') {
      return errObj['code'].trim();
    }
  }
  return null;
}

/**
 * Maps a machine error code or error object to a localized, safe user-friendly message.
 * Unknown codes or unexpected errors always fallback to a generic message without
 * technical details, stack traces, or exception messages.
 */
export function formatErrorMessage(error: unknown, fallback?: string): string {
  const code = extractErrorCode(error);

  if (code) {
    // Check feedback.errors.<codeInCamelCase>
    const normalizedCode = code.toLowerCase().replace(/[-_]+([a-z0-9])/g, (_, chr: string) => chr.toUpperCase());
    const directKey = `feedback.errors.${normalizedCode}`;
    const directTranslation = t(directKey, { defaultValue: '' });
    if (directTranslation) {
      return directTranslation;
    }

    // Attempt translation via @krona/config/i18n localizeError
    const localized = localizeError(code, { fallback: '' });
    if (localized && localized !== code) {
      return localized;
    }
  }

  // Safe fallback without leaking internal details
  if (fallback) {
    return fallback;
  }

  return t('feedback.errors.generic');
}
