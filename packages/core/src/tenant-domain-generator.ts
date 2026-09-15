/**
 * Tenant domain generator for organization registration.
 * FND-CORE-25
 *
 * The caller should provide crypto.randomInt in production; Math.random is unsuitable as it is not cryptographically secure.
 * This function does not check if the generated domain is already taken; the caller is responsible for uniqueness.
 */

export const TENANT_DOMAIN_ADJECTIVES: readonly string[] = Object.freeze([
  'yasny',
  'tikhy',
  'bystry',
  'zolotoy',
  'serebryany',
  'vesenny',
  'lesnoy',
  'morskoy',
  'gorny',
  'solnechny',
  'lunny',
  'zvyozdny',
  'snezhny',
  'teply',
  'svetly',
  'smely',
  'mudry',
  'veseliy',
  'dobry',
  'shchedry',
  'chisty',
  'zvonkiy',
  'legkiy',
  'vernyy',
  'gordyy',
  'yarkiy',
  'nezhny',
  'rechnoy',
  'polevoy',
  'sadovy',
  'tayozhny',
  'stepnoy',
]);

export const TENANT_DOMAIN_NOUNS: readonly string[] = Object.freeze([
  'sokol',
  'bor',
  'klen',
  'dub',
  'kedr',
  'les',
  'bereg',
  'kamen',
  'veter',
  'rassvet',
  'mayak',
  'parus',
  'kompas',
  'ruchey',
  'utes',
  'gorizont',
  'luch',
  'khrustal',
  'yantar',
  'granit',
  'orel',
  'volk',
  'los',
  'bobr',
  'grifon',
  'kit',
  'delfin',
  'sever',
  'yug',
  'zakat',
  'prostor',
  'tsvetok',
]);

export type RandomInt = (maxExclusive: number) => number;

/**
 * Generates a random tenant domain in format `<adjective>-<noun>-<4digits>`.
 * In production, pass crypto.randomInt; Math.random is insecure and must not be used.
 * Collisions with existing domains in the database must be handled by the caller.
 */
export function generateTenantDomain(_randomInt: RandomInt): string {
  throw new Error('не реализовано');
}
