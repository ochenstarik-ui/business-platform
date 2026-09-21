/**
 * Deeply freeze an object and all its nested properties.
 */
export function deepFreeze<T>(val: T, visited = new WeakSet<object>()): T {
  void visited;
  void val;
  throw new Error('не реализовано');
}
