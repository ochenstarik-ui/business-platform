export function toIsoInstant(value: Date | string): string | undefined {
  let date: Date;
  try {
    date = value instanceof Date ? value : new Date(value);
  } catch {
    return undefined;
  }
  if (isNaN(date.getTime())) {
    return undefined;
  }
  return date.toISOString();
}

export function toIsoDate(value: Date | string): string | undefined {
  return toIsoInstant(value)?.split('T', 1)[0];
}
