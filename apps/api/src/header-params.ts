export function parseQValue(raw: string): number {
  const trimmed = raw.trim().replace(/^"|"$/g, '').trim();
  if (trimmed === '') {
    return 1;
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    return 1;
  }
  if (num <= 0) {
    return 0;
  }
  if (num > 1) {
    return 1;
  }
  return num;
}

export function splitRespectingQuotes(input: string, delimiter: string): string[] {
  const parts: string[] = [];
  let current = '';
  let inQuotes = false;
  let escapeNext = false;

  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (!char) {
      continue;
    }
    if (escapeNext) {
      current += char;
      escapeNext = false;
      continue;
    }
    if (char === '\\' && inQuotes) {
      current += char;
      escapeNext = true;
      continue;
    }
    if (char === '"') {
      inQuotes = !inQuotes;
      current += char;
      continue;
    }
    if (char === delimiter && !inQuotes) {
      parts.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts;
}
