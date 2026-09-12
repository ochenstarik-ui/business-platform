import React, { type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  PlatformGeneratedSettings,
  type PlatformGeneratedSettingsProps,
  type SettingsField,
} from './PlatformGeneratedSettings.js';

const fields: SettingsField[] = [
  { key: 'title', type: 'text', label: 'Title', required: true, description: 'Public title' },
  { key: 'count', type: 'integer', label: 'Count', required: false },
  { key: 'enabled', type: 'boolean', label: 'Enabled', required: false },
  { key: 'day', type: 'date', label: 'Day', required: false },
  { key: 'startsAt', type: 'datetime', label: 'Starts at', required: false },
  { key: 'price', type: 'money', label: 'Price', required: false },
  {
    key: 'mode',
    type: 'select',
    label: 'Mode',
    required: false,
    options: [
      { value: 'safe', label: 'Safe' },
      { value: 'fast', label: 'Fast' },
    ],
  },
  {
    key: 'channels',
    type: 'multiselect',
    label: 'Channels',
    required: false,
    options: [
      { value: 'email', label: 'Email' },
      { value: 'push', label: 'Push' },
    ],
  },
  { key: 'payload', type: 'json', label: 'Payload', required: false },
];

function props(
  overrides: Partial<PlatformGeneratedSettingsProps> = {},
): PlatformGeneratedSettingsProps {
  return {
    schema: { groups: [{ key: 'general', label: 'General', fields }] },
    values: {},
    onChange: vi.fn(),
    ...overrides,
  };
}

function render(overrides: Partial<PlatformGeneratedSettingsProps> = {}): string {
  return renderToStaticMarkup(<PlatformGeneratedSettings {...props(overrides)} />);
}

function findGeneratedField(
  node: ReactNode,
  fieldKey: string,
): ReactElement<Record<string, unknown>> {
  if (!React.isValidElement(node)) throw new Error(`Field ${fieldKey} not found`);

  const element = node as ReactElement<Record<string, unknown>>;
  if (
    typeof element.type === 'function' &&
    element.type.name === 'GeneratedField' &&
    (element.props.field as SettingsField).key === fieldKey
  ) {
    return (
      element.type as (fieldProps: Record<string, unknown>) => ReactElement<Record<string, unknown>>
    )(element.props);
  }

  const children = React.Children.toArray(element.props.children as ReactNode);
  for (const child of children) {
    try {
      return findGeneratedField(child, fieldKey);
    } catch {
      // Continue searching sibling nodes.
    }
  }

  throw new Error(`Field ${fieldKey} not found`);
}

describe('PlatformGeneratedSettings', () => {
  it('renders groups and fields in descriptor order', () => {
    const html = render();
    expect(html).toContain('General');
    expect(fields.map((field) => html.indexOf(field.label))).toEqual(
      [...fields].map((field) => html.indexOf(field.label)).sort((a, b) => a - b),
    );
  });

  it('renders an empty state for an empty schema', () => {
    const html = render({ schema: { groups: [] } });
    expect(html).toContain('No settings');
    expect(html).toContain('krona-empty-state');
  });

  it('maps every field type to the correct control', () => {
    const html = render();
    expect(html).toMatch(/id="module-setting-general-title"[^>]*type="text"/);
    expect(html).toMatch(/id="module-setting-general-count"[^>]*type="number"[^>]*step="1"/);
    expect(html).toMatch(/id="module-setting-general-enabled"[^>]*type="checkbox"/);
    expect(html).toMatch(/id="module-setting-general-day"[^>]*type="date"/);
    expect(html).toMatch(/id="module-setting-general-startsAt"[^>]*type="datetime-local"/);
    expect(html).toMatch(/id="module-setting-general-price"[^>]*type="number"[^>]*step="1"/);
    expect(html).toContain('id="module-setting-general-mode"');
    expect(html).toMatch(/id="module-setting-general-channels"[^>]*multiple=""/);
    expect(html).toContain('<textarea id="module-setting-general-payload"');
    expect(html).toContain('Minor units');
  });

  it('renders values, options, required state, descriptions, and field errors', () => {
    const html = render({
      values: {
        title: 'Krona',
        count: 7,
        enabled: true,
        day: '2026-09-12',
        startsAt: '2026-09-12T15:30',
        price: '900719925474099255',
        mode: 'fast',
        channels: ['email', 'push'],
        payload: { retries: 3 },
      },
      errors: { count: 'Count is invalid' },
    });

    expect(html).toContain('value="Krona"');
    expect(html).toContain('value="7"');
    expect(html).toContain('checked=""');
    expect(html).toContain('value="900719925474099255"');
    expect(html).toContain('value="fast" selected=""');
    expect(html).toContain('value="email" selected=""');
    expect(html).toContain('&quot;retries&quot;: 3');
    expect(html).toContain('aria-required="true"');
    expect(html).toContain('Public title');
    expect(html).toContain('role="alert"');
    expect(html).toContain('Count is invalid');
  });

  it('uses empty controlled values when descriptor values are absent', () => {
    const html = render();
    expect(html).toMatch(/id="module-setting-general-title"[^>]*type="text"[^>]*value=""/);
    expect(html).toContain('<textarea id="module-setting-general-payload"');
  });

  it('disables every generated control', () => {
    const html = render({ disabled: true });
    expect(html.match(/ disabled=""/g) ?? []).toHaveLength(fields.length);
  });

  it('connects labels and controls accessibly', () => {
    const html = render();
    for (const field of fields) {
      const id = `module-setting-general-${field.key}`;
      expect(html).toContain(`for="${id}"`);
      expect(html).toContain(`id="${id}"`);
    }
  });

  it('calls onChange with text, boolean, and multiselect values', () => {
    const onChange = vi.fn();
    const tree = PlatformGeneratedSettings(props({ onChange }));

    const text = findGeneratedField(tree, 'title');
    (text.props.onChange as (event: unknown) => void)({ currentTarget: { value: 'New title' } });

    const checkbox = findGeneratedField(tree, 'enabled');
    const checkboxControl = React.Children.toArray(checkbox.props.children as ReactNode)[0] as
      ReactElement<Record<string, unknown>> | undefined;
    if (!checkboxControl) throw new Error('Checkbox control not found');
    (checkboxControl.props.onChange as (event: unknown) => void)({
      currentTarget: { checked: true },
    });

    const multiselect = findGeneratedField(tree, 'channels');
    (multiselect.props.onChange as (event: unknown) => void)({
      currentTarget: { selectedOptions: [{ value: 'email' }, { value: 'push' }] },
    });

    expect(onChange).toHaveBeenNthCalledWith(1, 'title', 'New title');
    expect(onChange).toHaveBeenNthCalledWith(2, 'enabled', true);
    expect(onChange).toHaveBeenNthCalledWith(3, 'channels', ['email', 'push']);
  });
});
