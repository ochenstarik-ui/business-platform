import { describe, it, expect } from 'vitest';
import {
  // Types & helpers
  resolveTheme,
  ThemeProvider,
  useTheme,
  DEFAULT_THEME_STORAGE_KEY,
  // Palette
  palette,
  kronaPalette,
  brandGold,
  brandGreen,
  warmNeutrals,
  darkNeutrals,
  semanticStatus,
  charts,
  scrollbar,
  shadows,
  overlay,
  // Themes
  softLightTheme,
  lightTheme,
  darkTheme,
  themes,
  defaultThemeName,
  defaultTheme,
  // Tokens & CSS
  kronaTokens,
  generateThemeCss,
  themeCss,
  themeToCssVariables,
  // Package version
  KRONA_CONFIG_VERSION,
} from '../src/index.js';
import type { KronaThemeTokens, ThemePreference } from '../src/index.js';

function extractObjectPaths(obj: Record<string, unknown>, prefix = ''): string[] {
  const paths: string[] = [];
  for (const [key, value] of Object.entries(obj)) {
    const fullPath = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      paths.push(...extractObjectPaths(value as Record<string, unknown>, fullPath));
    } else {
      paths.push(fullPath);
    }
  }
  return paths.sort();
}

describe('KRONA Design Tokens and Themes (KRONA-DEV-03)', () => {
  it('exports valid config version', () => {
    expect(KRONA_CONFIG_VERSION).toBe('0.1.0');
  });

  describe('Palette Invariants', () => {
    it('contains brand gold 500 as #B78335 and brand green 500 as #2F684C', () => {
      expect(brandGold[500]).toBe('#B78335');
      expect(brandGreen[500]).toBe('#2F684C');
      expect(palette.brandGold[500]).toBe('#B78335');
      expect(palette.brandGreen[500]).toBe('#2F684C');
      expect(kronaPalette.brandGold[500]).toBe('#B78335');
    });

    it('contains all warm neutrals from specification', () => {
      const warmValues = Object.values(warmNeutrals);
      const expectedWarm = [
        '#EFEEE8',
        '#F3F1EB',
        '#F0EEE8',
        '#F8F6F0',
        '#FBF9F3',
        '#E9E7E0',
        '#E5E3DC',
        '#EEECE5',
        '#E2E9E1',
        '#E7E5DF',
      ];
      for (const hex of expectedWarm) {
        expect(warmValues).toContain(hex);
      }
    });

    it('contains all dark neutrals from specification', () => {
      const darkValues = Object.values(darkNeutrals);
      const expectedDark = [
        '#1D1F1B',
        '#22241F',
        '#191B18',
        '#292B26',
        '#30322C',
        '#252722',
        '#3C3F37',
        '#34372F',
      ];
      for (const hex of expectedDark) {
        expect(darkValues).toContain(hex);
      }
    });

    it('contains semantic status without pure #FF0000', () => {
      expect(semanticStatus.danger.default).toBe('#A6534E');
      expect(semanticStatus.danger.strong).toBe('#87423E');
      expect(semanticStatus.danger.soft).toBe('#F1DFDC');
      expect(semanticStatus.danger.border).toBe('#DAB6B1');
      expect(semanticStatus.danger.text).toBe('#873F3B');

      const dangerValues = Object.values(semanticStatus.danger);
      expect(dangerValues).not.toContain('#FF0000');
      expect(dangerValues).not.toContain('#ff0000');
    });

    it('contains charts 1..10, scrollbar, shadows, and overlay', () => {
      expect(charts[1]).toBe('#3F7557');
      expect(charts[2]).toBe('#B78335');
      expect(charts[3]).toBe('#527286');
      expect(charts[10]).toBe('#77726A');

      expect(scrollbar.track).toBe('#ECEAE4');
      expect(scrollbar.thumb).toBe('#C6C4BC');
      expect(scrollbar.darkTrack).toBe('#252722');
      expect(scrollbar.darkThumb).toBe('#55584F');

      expect(shadows.soft).toContain('rgba');
      expect(shadows.medium).toContain('rgba');
      expect(shadows.strong).toContain('rgba');
      expect(overlay).toContain('rgba');
    });
  });

  describe('Theme Structure and Key Invariants', () => {
    it('ensures all 3 themes have an identical full set of keys', () => {
      const softLightPaths = extractObjectPaths(
        softLightTheme as unknown as Record<string, unknown>,
      );
      const lightPaths = extractObjectPaths(lightTheme as unknown as Record<string, unknown>);
      const darkPaths = extractObjectPaths(darkTheme as unknown as Record<string, unknown>);

      expect(softLightPaths.length).toBeGreaterThan(50);
      expect(lightPaths).toEqual(softLightPaths);
      expect(darkPaths).toEqual(softLightPaths);
    });

    it('ensures themes map contains all 3 themes and defaultTheme is soft-light', () => {
      expect(Object.keys(themes)).toEqual(['soft-light', 'light', 'dark']);
      expect(themes['soft-light']).toBe(softLightTheme);
      expect(themes.light).toBe(lightTheme);
      expect(themes.dark).toBe(darkTheme);
      expect(defaultThemeName).toBe('soft-light');
      expect(defaultTheme).toBe(softLightTheme);
    });

    it('contains all required role groups in KronaThemeTokens', () => {
      const requiredGroups: (keyof KronaThemeTokens)[] = [
        'bg',
        'surface',
        'text',
        'border',
        'divider',
        'sidebar',
        'green',
        'gold',
        'success',
        'warning',
        'danger',
        'info',
        'ai',
        'chart',
        'scrollbar',
        'shadow',
        'overlay',
        'input',
        'table',
        'topnav',
        'badge',
        'button',
      ];

      for (const group of requiredGroups) {
        expect(softLightTheme).toHaveProperty(group);
        expect(lightTheme).toHaveProperty(group);
        expect(darkTheme).toHaveProperty(group);
      }
    });
  });

  describe('Color Philosophy & Forbidden Values Invariants', () => {
    it('Soft Light does not contain #FFFFFF or #000000 on large surfaces (bg, surface, table)', () => {
      const bgValues = Object.values(softLightTheme.bg);
      const surfaceValues = Object.values(softLightTheme.surface);
      const tableValues = Object.values(softLightTheme.table);

      const forbidden = ['#FFFFFF', '#ffffff', '#000000'];

      for (const color of [...bgValues, ...surfaceValues, ...tableValues]) {
        expect(forbidden).not.toContain(color);
      }

      // Check key anchor tokens 1:1 with spec
      expect(softLightTheme.bg.app).toBe('#EFEEE8');
      expect(softLightTheme.bg.workspace).toBe('#F3F1EB');
      expect(softLightTheme.surface.default).toBe('#F8F6F0');
      expect(softLightTheme.surface.raised).toBe('#FBF9F3');
      expect(softLightTheme.table.background).toBe('#F8F6F0');
    });

    it('Light does not contain #FFFFFF on bg.workspace', () => {
      expect(lightTheme.bg.workspace).toBe('#F8F7F2');
      expect(lightTheme.bg.workspace).not.toBe('#FFFFFF');
      expect(lightTheme.bg.workspace).not.toBe('#ffffff');
    });

    it('Dark does not contain #000000 on bg.workspace', () => {
      expect(darkTheme.bg.workspace).toBe('#22241F');
      expect(darkTheme.bg.workspace).not.toBe('#000000');
    });

    it('Danger does not contain #FF0000 across all themes', () => {
      const allDangerColors = [
        ...Object.values(softLightTheme.danger),
        ...Object.values(lightTheme.danger),
        ...Object.values(darkTheme.danger),
        softLightTheme.badge.dangerBg,
        softLightTheme.badge.dangerText,
        softLightTheme.badge.dangerBorder,
        lightTheme.badge.dangerBg,
        lightTheme.badge.dangerText,
        lightTheme.badge.dangerBorder,
        darkTheme.badge.dangerBg,
        darkTheme.badge.dangerText,
        darkTheme.badge.dangerBorder,
      ];

      for (const color of allDangerColors) {
        expect(color.toUpperCase()).not.toBe('#FF0000');
      }
    });
  });

  describe('CSS Generation & Variable Names', () => {
    it('CSS generator generates all selectors: :root, [data-theme], @media', () => {
      const css = generateThemeCss();

      expect(css).toContain(':root {');
      expect(css).toContain('[data-theme="soft-light"] {');
      expect(css).toContain('[data-theme="light"] {');
      expect(css).toContain('[data-theme="dark"] {');
      expect(css).toContain('@media (prefers-color-scheme: dark) {');
      expect(css).toContain('[data-theme="system"] {');

      // Pre-generated string matches function call
      expect(themeCss).toBe(css);
    });

    it('themeToCssVariables produces valid --krona-* property names', () => {
      const vars = themeToCssVariables(softLightTheme);
      const varNames = Object.keys(vars);

      expect(varNames.length).toBeGreaterThan(50);
      for (const name of varNames) {
        expect(name).toMatch(/^--krona-[a-z0-9-]+$/);
      }

      // Check specific canonical tokens
      expect(vars['--krona-bg-app']).toBe('#EFEEE8');
      expect(vars['--krona-bg-workspace']).toBe('#F3F1EB');
      expect(vars['--krona-surface']).toBe('#F8F6F0');
      expect(vars['--krona-green']).toBe('#2F684C');
      expect(vars['--krona-gold']).toBe('#B78335');
      expect(vars['--krona-border']).toBe('#D8D5CB');
      expect(vars['--krona-sidebar']).toBe('#252722');
      expect(vars['--krona-success']).toBe('#3F7557');
      expect(vars['--krona-warning']).toBe('#A8752F');
      expect(vars['--krona-danger']).toBe('#A6534E');
      expect(vars['--krona-info']).toBe('#527286');
      expect(vars['--krona-overlay']).toBe('rgba(30, 31, 27, 0.42)');
    });

    it('kronaTokens returns valid var(--krona-*) strings for all leaves', () => {
      const leafValues: string[] = [];

      function collectLeaves(obj: Record<string, unknown>) {
        for (const value of Object.values(obj)) {
          if (typeof value === 'object' && value !== null) {
            collectLeaves(value as Record<string, unknown>);
          } else if (typeof value === 'string') {
            leafValues.push(value);
          }
        }
      }

      collectLeaves(kronaTokens as unknown as Record<string, unknown>);

      expect(leafValues.length).toBeGreaterThan(50);
      for (const ref of leafValues) {
        expect(ref).toMatch(/^var\(--krona-[a-z0-9-]+\)$/);
      }

      expect(kronaTokens.bg.workspace).toBe('var(--krona-bg-workspace)');
      expect(kronaTokens.surface.default).toBe('var(--krona-surface)');
      expect(kronaTokens.green.default).toBe('var(--krona-green)');
      expect(kronaTokens.gold.default).toBe('var(--krona-gold)');
      expect(kronaTokens.danger.default).toBe('var(--krona-danger)');
    });
  });

  describe('Theme Resolver & Context Helpers', () => {
    it('correctly resolves soft-light as default when preference is unspecified or invalid', () => {
      expect(resolveTheme('soft-light')).toBe('soft-light');
      expect(resolveTheme('light')).toBe('light');
      expect(resolveTheme('dark')).toBe('dark');
      expect(resolveTheme(undefined as unknown as ThemePreference)).toBe('soft-light');
      expect(resolveTheme('unknown' as ThemePreference)).toBe('soft-light');
    });

    it('correctly resolves system preference based on OS color-scheme', () => {
      expect(resolveTheme('system', false)).toBe('soft-light');
      expect(resolveTheme('system', true)).toBe('dark');
    });

    it('exports ThemeProvider, useTheme, and default storage key', () => {
      expect(DEFAULT_THEME_STORAGE_KEY).toBe('krona-theme');
      expect(typeof ThemeProvider).toBe('function');
      expect(typeof useTheme).toBe('function');
    });
  });
});
