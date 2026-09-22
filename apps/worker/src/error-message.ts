/**
 * Преобразует пойманную ошибку любого типа в строку сообщения.
 */
export function errorMessage(error: unknown): string {
  void error;
  throw new Error('не реализовано');
}
