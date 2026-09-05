/**
 * KRONA Color System Palette
 * Source: docs/krona/KRONA-COLOR-SYSTEM.md, docs/37-DESIGN-SYSTEM.md, ADR-014
 */

export const brandGold = {
  50: '#F7F0E3',
  100: '#EFE3CD',
  200: '#E1C99E',
  300: '#D1AA6A',
  400: '#C39245',
  500: '#B78335',
  600: '#9E702D',
  700: '#805923',
  800: '#61431D',
  900: '#443016',
} as const;

export const brandGreen = {
  50: '#F0F5F1',
  100: '#DDE9DF',
  200: '#BDD4C3',
  300: '#8FB59A',
  400: '#5D8D6D',
  500: '#2F684C',
  600: '#285A42',
  700: '#214B37',
  800: '#1D3E30',
  900: '#183328',
} as const;

export const warmNeutrals = {
  bgApp: '#EFEEE8',
  bgWorkspace: '#F3F1EB',
  bgSection: '#F0EEE8',
  surfaceDefault: '#F8F6F0',
  surfaceRaised: '#FBF9F3',
  surfaceMuted: '#E9E7E0',
  surfaceSunken: '#E5E3DC',
  surfaceHover: '#EEECE5',
  surfaceSelected: '#E2E9E1',
  surfaceDisabled: '#E7E5DF',
} as const;

export const darkNeutrals = {
  bgApp: '#1D1F1B',
  bgWorkspace: '#22241F',
  sidebarBg: '#191B18',
  surfaceDefault: '#292B26',
  surfaceRaised: '#30322C',
  surfaceMuted: '#252722',
  borderDefault: '#3C3F37',
  borderSubtle: '#34372F',
} as const;

export const statusSuccess = {
  default: '#3F7557',
  strong: '#315F46',
  soft: '#DDE9E0',
  border: '#B9D1BF',
  text: '#315F46',
} as const;

export const statusWarning = {
  default: '#A8752F',
  strong: '#865A22',
  soft: '#F2E7D3',
  border: '#DEC59B',
  text: '#80571F',
} as const;

export const statusDanger = {
  default: '#A6534E',
  strong: '#87423E',
  soft: '#F1DFDC',
  border: '#DAB6B1',
  text: '#873F3B',
} as const;

export const statusInfo = {
  default: '#527286',
  strong: '#405F70',
  soft: '#DFE7EA',
  border: '#BACBD1',
  text: '#405F70',
} as const;

export const statusAi = {
  primary: '#B78335',
  hover: '#9E702D',
  soft: '#EFE3CD',
  surface: '#F6F0E4',
  border: '#DCC496',
  text: '#6F4C20',
} as const;

export const semanticStatus = {
  success: statusSuccess,
  warning: statusWarning,
  danger: statusDanger,
  info: statusInfo,
  ai: statusAi,
} as const;

export const charts = {
  1: '#3F7557',
  2: '#B78335',
  3: '#527286',
  4: '#8A6F8D',
  5: '#B16D50',
  6: '#6F8060',
  7: '#A08055',
  8: '#697A78',
  9: '#98706C',
  10: '#77726A',
} as const;

export const scrollbar = {
  track: '#ECEAE4',
  thumb: '#C6C4BC',
  thumbHover: '#AAA9A2',
  darkTrack: '#252722',
  darkThumb: '#55584F',
} as const;

export const shadows = {
  soft: 'rgba(54, 50, 40, 0.06)',
  medium: 'rgba(54, 50, 40, 0.10)',
  strong: 'rgba(42, 39, 31, 0.16)',
} as const;

export const overlay = 'rgba(30, 31, 27, 0.42)' as const;

export const kronaPalette = {
  brandGold,
  brandGreen,
  warmNeutrals,
  darkNeutrals,
  semanticStatus,
  charts,
  scrollbar,
  shadows,
  overlay,
} as const;

export const palette = kronaPalette;
