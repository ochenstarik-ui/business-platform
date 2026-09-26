import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DateTimeValue, DateValue, RelativeTime } from '../src/index.js';

const INSTANT = '2026-09-26T07:08:09.123Z';
const UI_SRC = path.resolve(__dirname, '../src');

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    return entry.isDirectory()
      ? sourceFiles(entryPath)
      : /\.[jt]sx?$/.test(entry.name)
        ? [entryPath]
        : [];
  });
}

function definitionPaths(symbol: string): string[] {
  const pattern = new RegExp(
    `\\b(?:function\\s+${symbol}\\b|(?:const|let|var)\\s+${symbol}\\b\\s*=)`,
  );
  return sourceFiles(UI_SRC)
    .filter((filePath) => pattern.test(readFileSync(filePath, 'utf8')))
    .map((filePath) => path.relative(UI_SRC, filePath).replace(/\\/g, '/'));
}

describe('FND-UI-13 canonical ISO strings', () => {
  it('renders the calendar day for DateValue', () => {
    expect(renderToStaticMarkup(<DateValue value={INSTANT} timeZone="UTC" />)).toContain(
      'dateTime="2026-09-26"',
    );
  });

  it.each([
    ['DateTimeValue', <DateTimeValue key="date-time" value={INSTANT} timeZone="UTC" />],
    [
      'RelativeTime',
      <RelativeTime
        key="relative"
        value={INSTANT}
        baseDate="2026-09-26T07:09:09.123Z"
        timeZone="UTC"
      />,
    ],
  ])('renders the complete instant for %s', (_name, component) => {
    expect(renderToStaticMarkup(component)).toContain(`dateTime="${INSTANT}"`);
  });

  it.each([
    ['DateValue', <DateValue key="date" value="не дата" timeZone="UTC" />],
    ['DateTimeValue', <DateTimeValue key="date-time" value="не дата" timeZone="UTC" />],
    [
      'RelativeTime',
      <RelativeTime key="relative" value="не дата" baseDate={INSTANT} timeZone="UTC" />,
    ],
  ])('omits dateTime without crashing for an unreadable %s value', (_name, component) => {
    const html = renderToStaticMarkup(component);
    expect(html).toContain('<time');
    expect(html).not.toContain('dateTime=');
  });

  it('has no toIsoString definition anywhere in packages/ui/src', () => {
    expect(
      definitionPaths('toIsoString'),
      'Definitions of toIsoString remain in packages/ui/src (paths use forward slashes)',
    ).toEqual([]);
  });
});
