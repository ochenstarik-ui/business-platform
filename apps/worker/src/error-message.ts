/**
 * Преобразует пойманную ошибку любого типа в строку сообщения.
 */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
