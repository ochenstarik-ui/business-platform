/**
 * Токены дизайн-системы и базовые UI компоненты (без бизнес-логики).
 * Согласно ADR-014 / 37-DESIGN-SYSTEM.md / PILOT-1-CODEBASE-LAYOUT.md.
 */

export const brandTokens = {
  colors: {
    primary: '#2D5A27', // natural green
    accent: '#D4AF37', // gold
    neutral: '#222222', // black graphite
    background: '#FAF8F5', // warm beige
  },
  typography: {
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  },
} as const;
