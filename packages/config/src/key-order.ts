/**
 * Сравнение имён ключей для устойчивого канонического порядка по кодовым единицам (< / >).
 * Порядок обязан не зависеть от локали хоста (localeCompare не используется).
 */
export function compareKeys(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}
