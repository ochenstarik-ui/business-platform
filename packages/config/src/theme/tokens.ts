/**
 * KRONA Design Tokens and CSS Generation
 * Source: docs/krona/KRONA-COLOR-SYSTEM.md, docs/37-DESIGN-SYSTEM.md, ADR-014
 */

import type { KronaBreakpoints, KronaThemeTokens, KronaTouchTargets } from './types.js';
import { darkTheme, lightTheme, softLightTheme } from './themes.js';

function toKebabCase(str: string): string {
  return str.replace(/([a-z0-9]|(?=[A-Z]))([A-Z])/g, '$1-$2').toLowerCase();
}

/**
 * Responsive breakpoint tokens.
 * - sm: 640px (Small tablets, large mobile landscape)
 * - md: 768px (Tablets, narrow/mobile boundary where sidebars collapse and tables switch to cards)
 * - lg: 1024px (Small desktops, landscape tablets)
 * - xl: 1280px (Standard desktop baseline)
 * - mobile: 768px (Mobile breakpoint alias for md)
 */
export const kronaBreakpoints: KronaBreakpoints = {
  sm: '640px',
  md: '768px',
  lg: '1024px',
  xl: '1280px',
  mobile: '768px',
};

/**
 * Touch target minimum size token (WCAG 2.5.5 touch target minimum: 44px).
 */
export const kronaTouchTargets: KronaTouchTargets = {
  min: '44px',
};

/**
 * Converts a typed KronaThemeTokens object into a map of CSS custom properties (--krona-*).
 */
export function themeToCssVariables(theme: KronaThemeTokens): Record<string, string> {
  const vars: Record<string, string> = {};

  vars['--krona-overlay'] = theme.overlay;

  // Responsive Breakpoints and Touch Targets
  vars['--krona-breakpoint-sm'] = kronaBreakpoints.sm;
  vars['--krona-breakpoint-md'] = kronaBreakpoints.md;
  vars['--krona-breakpoint-lg'] = kronaBreakpoints.lg;
  vars['--krona-breakpoint-xl'] = kronaBreakpoints.xl;
  vars['--krona-breakpoint-mobile'] = kronaBreakpoints.mobile;
  vars['--krona-touch-target-min'] = kronaTouchTargets.min;

  for (const [groupKey, groupVal] of Object.entries(theme)) {
    if (groupKey === 'overlay') continue;
    if (typeof groupVal === 'object' && groupVal !== null) {
      for (const [tokenKey, tokenVal] of Object.entries(groupVal)) {
        const kebabKey = toKebabCase(tokenKey);
        const varName = `--krona-${groupKey}-${kebabKey}`;
        vars[varName] = String(tokenVal);

        // Aliases matching KRONA-COLOR-SYSTEM §28
        if (groupKey === 'surface' && tokenKey === 'default') {
          vars['--krona-surface'] = String(tokenVal);
        } else if (groupKey === 'border' && tokenKey === 'default') {
          vars['--krona-border'] = String(tokenVal);
        } else if (groupKey === 'divider' && tokenKey === 'default') {
          vars['--krona-divider'] = String(tokenVal);
        } else if (groupKey === 'sidebar' && tokenKey === 'background') {
          vars['--krona-sidebar'] = String(tokenVal);
        } else if (groupKey === 'green' && tokenKey === 'default') {
          vars['--krona-green'] = String(tokenVal);
        } else if (groupKey === 'gold' && tokenKey === 'default') {
          vars['--krona-gold'] = String(tokenVal);
        } else if (groupKey === 'success' && tokenKey === 'default') {
          vars['--krona-success'] = String(tokenVal);
        } else if (groupKey === 'warning' && tokenKey === 'default') {
          vars['--krona-warning'] = String(tokenVal);
        } else if (groupKey === 'danger' && tokenKey === 'default') {
          vars['--krona-danger'] = String(tokenVal);
        } else if (groupKey === 'info' && tokenKey === 'default') {
          vars['--krona-info'] = String(tokenVal);
        } else if (groupKey === 'ai' && tokenKey === 'primary') {
          vars['--krona-ai'] = String(tokenVal);
        }
      }
    }
  }

  return vars;
}

/**
 * Canonical token key comparison using strict < / > (locale-independent).
 */
export function compareTokenKeys(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Renders a CSS block with variable declarations sorted deterministically by key.
 */
export function renderCssBlock(selector: string, vars: Record<string, string>): string {
  const lines = Object.entries(vars)
    .sort(([a], [b]) => compareTokenKeys(a, b))
    .map(([k, v]) => `  ${k}: ${v};`)
    .join('\n');
  return `${selector} {\n${lines}\n}`;
}

/**
 * Generates comprehensive CSS stylesheets defining :root (soft-light default),
 * [data-theme="soft-light"], [data-theme="light"], [data-theme="dark"],
 * and @media (prefers-color-scheme: dark).
 */
export function generateThemeCss(): string {
  const softLightVars = themeToCssVariables(softLightTheme);
  const lightVars = themeToCssVariables(lightTheme);
  const darkVars = themeToCssVariables(darkTheme);

  const rootBlock = renderCssBlock(':root', softLightVars);
  const softLightBlock = renderCssBlock('[data-theme="soft-light"]', softLightVars);
  const lightBlock = renderCssBlock('[data-theme="light"]', lightVars);
  const darkBlock = renderCssBlock('[data-theme="dark"]', darkVars);

  const darkIndentLines = Object.entries(darkVars)
    .sort(([a], [b]) => compareTokenKeys(a, b))
    .map(([k, v]) => `    ${k}: ${v};`)
    .join('\n');

  const mediaQuery = `@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]):not([data-theme="soft-light"]) {
${darkIndentLines}
  }
  [data-theme="system"] {
${darkIndentLines}
  }
}`;

  return [rootBlock, softLightBlock, lightBlock, darkBlock, mediaQuery].join('\n\n');
}

export const themeCss = generateThemeCss();

/**
 * Type-safe access to CSS custom property variables.
 * Each leaf is a string representing 'var(--krona-...)'.
 */
export const kronaTokens: KronaThemeTokens = {
  bg: {
    app: 'var(--krona-bg-app)',
    workspace: 'var(--krona-bg-workspace)',
    section: 'var(--krona-bg-section)',
  },
  surface: {
    default: 'var(--krona-surface)',
    raised: 'var(--krona-surface-raised)',
    muted: 'var(--krona-surface-muted)',
    sunken: 'var(--krona-surface-sunken)',
    hover: 'var(--krona-surface-hover)',
    selected: 'var(--krona-surface-selected)',
    disabled: 'var(--krona-surface-disabled)',
  },
  text: {
    primary: 'var(--krona-text-primary)',
    secondary: 'var(--krona-text-secondary)',
    tertiary: 'var(--krona-text-tertiary)',
    muted: 'var(--krona-text-muted)',
    disabled: 'var(--krona-text-disabled)',
    inverse: 'var(--krona-text-inverse)',
    brand: 'var(--krona-text-brand)',
    link: 'var(--krona-text-link)',
    linkHover: 'var(--krona-text-link-hover)',
  },
  border: {
    subtle: 'var(--krona-border-subtle)',
    default: 'var(--krona-border)',
    strong: 'var(--krona-border-strong)',
    focus: 'var(--krona-border-focus)',
  },
  divider: {
    default: 'var(--krona-divider)',
    strong: 'var(--krona-divider-strong)',
  },
  sidebar: {
    background: 'var(--krona-sidebar)',
    backgroundDeep: 'var(--krona-sidebar-background-deep)',
    surface: 'var(--krona-sidebar-surface)',
    hover: 'var(--krona-sidebar-hover)',
    active: 'var(--krona-sidebar-active)',
    border: 'var(--krona-sidebar-border)',
    text: 'var(--krona-sidebar-text)',
    textSecondary: 'var(--krona-sidebar-text-secondary)',
    textMuted: 'var(--krona-sidebar-text-muted)',
    textActive: 'var(--krona-sidebar-text-active)',
    icon: 'var(--krona-sidebar-icon)',
    iconActive: 'var(--krona-sidebar-icon-active)',
    activeIndicator: 'var(--krona-sidebar-active-indicator)',
  },
  green: {
    default: 'var(--krona-green)',
    hover: 'var(--krona-green-hover)',
    active: 'var(--krona-green-active)',
    soft: 'var(--krona-green-soft)',
  },
  gold: {
    default: 'var(--krona-gold)',
    hover: 'var(--krona-gold-hover)',
    active: 'var(--krona-gold-active)',
    soft: 'var(--krona-gold-soft)',
  },
  success: {
    default: 'var(--krona-success)',
    strong: 'var(--krona-success-strong)',
    soft: 'var(--krona-success-soft)',
    border: 'var(--krona-success-border)',
    text: 'var(--krona-success-text)',
  },
  warning: {
    default: 'var(--krona-warning)',
    strong: 'var(--krona-warning-strong)',
    soft: 'var(--krona-warning-soft)',
    border: 'var(--krona-warning-border)',
    text: 'var(--krona-warning-text)',
  },
  danger: {
    default: 'var(--krona-danger)',
    strong: 'var(--krona-danger-strong)',
    soft: 'var(--krona-danger-soft)',
    border: 'var(--krona-danger-border)',
    text: 'var(--krona-danger-text)',
  },
  info: {
    default: 'var(--krona-info)',
    strong: 'var(--krona-info-strong)',
    soft: 'var(--krona-info-soft)',
    border: 'var(--krona-info-border)',
    text: 'var(--krona-info-text)',
  },
  ai: {
    primary: 'var(--krona-ai)',
    hover: 'var(--krona-ai-hover)',
    soft: 'var(--krona-ai-soft)',
    surface: 'var(--krona-ai-surface)',
    border: 'var(--krona-ai-border)',
    text: 'var(--krona-ai-text)',
  },
  chart: {
    1: 'var(--krona-chart-1)',
    2: 'var(--krona-chart-2)',
    3: 'var(--krona-chart-3)',
    4: 'var(--krona-chart-4)',
    5: 'var(--krona-chart-5)',
    6: 'var(--krona-chart-6)',
    7: 'var(--krona-chart-7)',
    8: 'var(--krona-chart-8)',
    9: 'var(--krona-chart-9)',
    10: 'var(--krona-chart-10)',
  },
  scrollbar: {
    track: 'var(--krona-scrollbar-track)',
    thumb: 'var(--krona-scrollbar-thumb)',
    thumbHover: 'var(--krona-scrollbar-thumb-hover)',
  },
  shadow: {
    soft: 'var(--krona-shadow-soft)',
    medium: 'var(--krona-shadow-medium)',
    strong: 'var(--krona-shadow-strong)',
  },
  overlay: 'var(--krona-overlay)',
  input: {
    background: 'var(--krona-input-background)',
    backgroundHover: 'var(--krona-input-background-hover)',
    backgroundDisabled: 'var(--krona-input-background-disabled)',
    border: 'var(--krona-input-border)',
    borderHover: 'var(--krona-input-border-hover)',
    borderFocus: 'var(--krona-input-border-focus)',
    text: 'var(--krona-input-text)',
    placeholder: 'var(--krona-input-placeholder)',
    label: 'var(--krona-input-label)',
  },
  table: {
    background: 'var(--krona-table-background)',
    header: 'var(--krona-table-header)',
    headerText: 'var(--krona-table-header-text)',
    row: 'var(--krona-table-row)',
    rowHover: 'var(--krona-table-row-hover)',
    rowSelected: 'var(--krona-table-row-selected)',
    rowDisabled: 'var(--krona-table-row-disabled)',
    divider: 'var(--krona-table-divider)',
    footer: 'var(--krona-table-footer)',
  },
  topnav: {
    background: 'var(--krona-topnav-background)',
    text: 'var(--krona-topnav-text)',
    textHover: 'var(--krona-topnav-text-hover)',
    textActive: 'var(--krona-topnav-text-active)',
    indicator: 'var(--krona-topnav-indicator)',
    hover: 'var(--krona-topnav-hover)',
    border: 'var(--krona-topnav-border)',
  },
  badge: {
    neutralBg: 'var(--krona-badge-neutral-bg)',
    neutralText: 'var(--krona-badge-neutral-text)',
    neutralBorder: 'var(--krona-badge-neutral-border)',
    greenBg: 'var(--krona-badge-green-bg)',
    greenText: 'var(--krona-badge-green-text)',
    greenBorder: 'var(--krona-badge-green-border)',
    goldBg: 'var(--krona-badge-gold-bg)',
    goldText: 'var(--krona-badge-gold-text)',
    goldBorder: 'var(--krona-badge-gold-border)',
    warningBg: 'var(--krona-badge-warning-bg)',
    warningText: 'var(--krona-badge-warning-text)',
    warningBorder: 'var(--krona-badge-warning-border)',
    dangerBg: 'var(--krona-badge-danger-bg)',
    dangerText: 'var(--krona-badge-danger-text)',
    dangerBorder: 'var(--krona-badge-danger-border)',
  },
  button: {
    primaryBg: 'var(--krona-button-primary-bg)',
    primaryHover: 'var(--krona-button-primary-hover)',
    primaryActive: 'var(--krona-button-primary-active)',
    primaryText: 'var(--krona-button-primary-text)',
    primaryDisabled: 'var(--krona-button-primary-disabled)',
    secondaryBg: 'var(--krona-button-secondary-bg)',
    secondaryHover: 'var(--krona-button-secondary-hover)',
    secondaryActive: 'var(--krona-button-secondary-active)',
    secondaryText: 'var(--krona-button-secondary-text)',
    secondaryBorder: 'var(--krona-button-secondary-border)',
    goldBg: 'var(--krona-button-gold-bg)',
    goldHover: 'var(--krona-button-gold-hover)',
    goldActive: 'var(--krona-button-gold-active)',
    goldText: 'var(--krona-button-gold-text)',
  },
};
