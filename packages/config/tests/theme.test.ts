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
  compareTokenKeys,
  renderCssBlock,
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

  describe('Canonical Token Key Ordering (FND-CFG-9)', () => {
    describe('compareTokenKeys', () => {
      it('returns -1 when a < b, 1 when a > b, and 0 when a === b', () => {
        expect(compareTokenKeys('alpha', 'beta')).toBe(-1);
        expect(compareTokenKeys('beta', 'alpha')).toBe(1);
        expect(compareTokenKeys('same', 'same')).toBe(0);
        expect(compareTokenKeys('', '')).toBe(0);
      });

      it('orders mixed-case Latin strictly by code units (< / >), unlike localeCompare', () => {
        // In ASCII/code units: 'B' (0x42 / 66) < 'a' (0x61 / 97)
        // In locale-based comparisons (e.g. en), lowercase 'a' often collates before uppercase 'B'
        expect('B' < 'a').toBe(true);
        expect(compareTokenKeys('B', 'a')).toBe(-1);
        expect(compareTokenKeys('a', 'B')).toBe(1);

        expect('Z' < 'a').toBe(true);
        expect(compareTokenKeys('Z', 'a')).toBe(-1);
        expect(compareTokenKeys('a', 'Z')).toBe(1);

        const latinKeys = ['beta', 'Alpha', 'alpha', 'Beta'];
        const sorted = [...latinKeys].sort(compareTokenKeys);
        // ASCII order: 'Alpha' < 'Beta' < 'alpha' < 'beta'
        expect(sorted).toEqual(['Alpha', 'Beta', 'alpha', 'beta']);
      });

      it('orders Cyrillic strictly by code units: ж (1078) before ё (1105), diverging from Russian alphabetical order', () => {
        // In Russian alphabet / locale collation, 'ё' comes before 'ж' (e, ё, ж).
        // In Unicode code units, 'ж' is U+0436 (1078) and 'ё' is U+0451 (1105).
        // Strict < / > puts 'ж' before 'ё'.
        expect('ж' < 'ё').toBe(true);
        expect('ж'.charCodeAt(0)).toBeLessThan('ё'.charCodeAt(0));

        expect(compareTokenKeys('ж', 'ё')).toBe(-1);
        expect(compareTokenKeys('ё', 'ж')).toBe(1);

        const cyrillicKeys = ['ё', 'ж', 'е'];
        const sorted = [...cyrillicKeys].sort(compareTokenKeys);
        // Code units: 'е' (1077) < 'ж' (1078) < 'ё' (1105)
        expect(sorted).toEqual(['е', 'ж', 'ё']);
      });

      it('orders Latin before Cyrillic strictly by code units', () => {
        // In ASCII/code units: 'z' (122) < 'а' (Cyrillic small a, 1072)
        expect('z' < 'а').toBe(true);
        expect(compareTokenKeys('z', 'а')).toBe(-1);
        expect(compareTokenKeys('а', 'z')).toBe(1);

        const mixed = ['я', 'z', '1', 'А', 'a'];
        const sorted = [...mixed].sort(compareTokenKeys);
        // '1' (49) < 'a' (97) < 'z' (122) < 'А' (1040) < 'я' (1103)
        expect(sorted).toEqual(['1', 'a', 'z', 'А', 'я']);
      });

      it('preserves relative stability for equal keys', () => {
        expect(compareTokenKeys('--krona-token', '--krona-token')).toBe(0);
        const pairs: [string, number][] = [
          ['--krona-a', 1],
          ['--krona-a', 2],
          ['--krona-b', 3],
        ];
        const sorted = [...pairs].sort(([a], [b]) => compareTokenKeys(a, b));
        expect(sorted).toEqual([
          ['--krona-a', 1],
          ['--krona-a', 2],
          ['--krona-b', 3],
        ]);
      });
    });

    describe('renderCssBlock', () => {
      it('renders CSS block with variable declarations sorted deterministically by code units', () => {
        // Dataset where code-unit sorting explicitly contradicts localeCompare
        const vars: Record<string, string> = {
          '--krona-ё': 'val-yo',
          '--krona-ж': 'val-zh',
          '--krona-a': 'val-a',
          '--krona-B': 'val-B',
          '--krona-z': 'val-z',
          '--krona-1': 'val-1',
          '--krona-А': 'val-cyr-A',
        };

        const rendered = renderCssBlock(':root', vars);

        // Extract declared variable names from rendered block in order
        const extractedKeys = [...rendered.matchAll(/^\s+(--krona-[^:]+):/gm)].map((m) => m[1]);

        // Strict code unit ordering:
        // '--krona-1' (49) < '--krona-B' (66) < '--krona-a' (97) < '--krona-z' (122)
        // < '--krona-А' (1040) < '--krona-ж' (1078) < '--krona-ё' (1105)
        const expectedOrder = [
          '--krona-1',
          '--krona-B',
          '--krona-a',
          '--krona-z',
          '--krona-А',
          '--krona-ж',
          '--krona-ё',
        ];

        expect(extractedKeys).toEqual(expectedOrder);
      });

      it('formats selector, indentation, and semicolons correctly', () => {
        const block = renderCssBlock('[data-theme="test"]', {
          '--krona-beta': '#222',
          '--krona-alpha': '#111',
        });

        expect(block).toBe('[data-theme="test"] {\n  --krona-alpha: #111;\n  --krona-beta: #222;\n}');
      });

      it('produces byte-for-byte identical output regardless of property insertion order', () => {
        const obj1: Record<string, string> = {
          '--krona-z': '3',
          '--krona-a': '1',
          '--krona-m': '2',
        };

        const obj2: Record<string, string> = {
          '--krona-a': '1',
          '--krona-m': '2',
          '--krona-z': '3',
        };

        const obj3: Record<string, string> = {
          '--krona-m': '2',
          '--krona-z': '3',
          '--krona-a': '1',
        };

        const css1 = renderCssBlock(':root', obj1);
        const css2 = renderCssBlock(':root', obj2);
        const css3 = renderCssBlock(':root', obj3);

        expect(css1).toBe(css2);
        expect(css2).toBe(css3);
      });
    });

    describe('generateThemeCss and themeCss Deterministic Key Sorting', () => {
      function extractDeclarationBlocks(cssText: string): Array<{ selector: string; varLines: string[] }> {
        const blocks: Array<{ selector: string; varLines: string[] }> = [];
        const stack: Array<{ selector: string }> = [];
        let textBuffer = '';

        for (let i = 0; i < cssText.length; i++) {
          const char = cssText[i];
          if (char === '{') {
            stack.push({ selector: textBuffer.trim() });
            textBuffer = '';
          } else if (char === '}') {
            const top = stack.pop();
            if (top) {
              const varLines = [...textBuffer.matchAll(/^\s+(--krona-[a-z0-9-]+):/gm)].map((m) => m[1]);
              if (varLines.length > 0) {
                blocks.push({
                  selector: top.selector,
                  varLines,
                });
              }
            }
            textBuffer = '';
          } else {
            textBuffer += char;
          }
        }

        return blocks;
      }

      it('ensures all CSS variable declarations across all blocks in generateThemeCss() are strictly sorted by code units', () => {
        const css = generateThemeCss();

        const blocks = extractDeclarationBlocks(css);

        // Exactly 6 blocks must be generated: 4 top-level themes + 2 nested within @media (prefers-color-scheme: dark)
        const expectedSelectors = [
          ':root',
          '[data-theme="soft-light"]',
          '[data-theme="light"]',
          '[data-theme="dark"]',
          ':root:not([data-theme="light"]):not([data-theme="soft-light"])',
          '[data-theme="system"]',
        ];

        expect(blocks.map((b) => b.selector)).toEqual(expectedSelectors);
        expect(blocks.length).toBe(6);

        let totalBlocksChecked = 0;

        for (const block of blocks) {
          const { varLines } = block;

          expect(varLines.length).toBeGreaterThan(1);
          totalBlocksChecked++;
          for (let i = 0; i < varLines.length - 1; i++) {
            const current = varLines[i];
            const next = varLines[i + 1];

            // Verify strict ascending order via < / >
            expect(current < next).toBe(true);
            expect(compareTokenKeys(current, next)).toBe(-1);
          }
        }

        // Must have checked exactly 6 declaration blocks
        expect(totalBlocksChecked).toBe(6);
      });

      it('fails verification if variable declarations inside a nested media query block are out of order', () => {
        const malformedMediaCss = `
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]):not([data-theme="soft-light"]) {
    --krona-warning: #D49742;
    --krona-ai: #C99A4D;
  }
}
`;
        const blocks = extractDeclarationBlocks(malformedMediaCss);
        expect(blocks.length).toBe(1);
        expect(blocks[0].selector).toBe(':root:not([data-theme="light"]):not([data-theme="soft-light"])');

        expect(() => {
          for (let i = 0; i < blocks[0].varLines.length - 1; i++) {
            const current = blocks[0].varLines[i];
            const next = blocks[0].varLines[i + 1];
            expect(current < next).toBe(true);
            expect(compareTokenKeys(current, next)).toBe(-1);
          }
        }).toThrow();
      });

      it('ensures themeCss matches generateThemeCss() byte-for-byte and has strictly sorted declarations', () => {
        expect(themeCss).toBe(generateThemeCss());

        // Test that adjacent variable lines in themeCss root block are strictly sorted
        const rootMatch = themeCss.match(/:root \{([^}]+)\}/);
        expect(rootMatch).not.toBeNull();
        if (!rootMatch) {
          throw new Error('Expected root declaration block in themeCss');
        }
        const rootVars = [...rootMatch[1].matchAll(/^\s+(--krona-[a-z0-9-]+):/gm)].map((m) => m[1]);
        expect(rootVars.length).toBeGreaterThan(50);
        for (let i = 0; i < rootVars.length - 1; i++) {
          expect(rootVars[i] < rootVars[i + 1]).toBe(true);
        }
      });
    });
  });
});
