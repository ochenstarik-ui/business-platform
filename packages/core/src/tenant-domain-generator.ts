/**
 * Tenant domain generator for organization registration.
 * FND-CORE-25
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
 * Generates a random tenant domain in the format `<adjective>-<noun>-<4digits>`.
 * The caller should provide crypto.randomInt in production; Math.random is unsuitable as it is not cryptographically secure.
 * Collisions with already taken domains are not checked; the caller is responsible for uniqueness in the database.
 *
 * @param randomInt - Function returning an integer in [0, maxExclusive)
 * @returns Normalized tenant domain string
 */
export function generateTenantDomain(randomInt: RandomInt): string {
  if (typeof randomInt !== 'function') {
    throw new TypeError('randomInt must be a function');
  }

  const adjIndex = randomInt(TENANT_DOMAIN_ADJECTIVES.length);
  const nounIndex = randomInt(TENANT_DOMAIN_NOUNS.length);
  const num = randomInt(10_000);

  if (
    !Number.isInteger(adjIndex) ||
    adjIndex < 0 ||
    adjIndex >= TENANT_DOMAIN_ADJECTIVES.length ||
    !Number.isInteger(nounIndex) ||
    nounIndex < 0 ||
    nounIndex >= TENANT_DOMAIN_NOUNS.length ||
    !Number.isInteger(num) ||
    num < 0 ||
    num > 9999
  ) {
    throw new RangeError('randomInt returned an out-of-range value');
  }

  const adjective = TENANT_DOMAIN_ADJECTIVES[adjIndex]!;
  const noun = TENANT_DOMAIN_NOUNS[nounIndex]!;
  const formattedNum = String(num).padStart(4, '0');

  return `${adjective}-${noun}-${formattedNum}`;
}
