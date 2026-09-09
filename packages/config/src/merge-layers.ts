/**
 * Merges multiple configuration layers into a single object.
 * Later layers override earlier layers (last-wins).
 */
export function mergeConfigLayers(
  ...layers: ReadonlyArray<Record<string, unknown>>
): Record<string, unknown> {
  void layers;
  throw new Error('не реализовано');
}
