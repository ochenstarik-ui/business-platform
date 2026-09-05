/**
 * KRONA Theme Types and Token Interfaces
 * Source: docs/krona/KRONA-COLOR-SYSTEM.md, docs/37-DESIGN-SYSTEM.md, ADR-014
 */

export type ThemeName = 'soft-light' | 'light' | 'dark';
export type ThemePreference = 'soft-light' | 'light' | 'dark' | 'system';
export type ResolvedTheme = 'soft-light' | 'light' | 'dark';

export interface KronaBgTokens {
  app: string;
  workspace: string;
  section: string;
}

export interface KronaSurfaceTokens {
  default: string;
  raised: string;
  muted: string;
  sunken: string;
  hover: string;
  selected: string;
  disabled: string;
}

export interface KronaTextTokens {
  primary: string;
  secondary: string;
  tertiary: string;
  muted: string;
  disabled: string;
  inverse: string;
  brand: string;
  link: string;
  linkHover: string;
}

export interface KronaBorderTokens {
  subtle: string;
  default: string;
  strong: string;
  focus: string;
}

export interface KronaDividerTokens {
  default: string;
  strong: string;
}

export interface KronaSidebarTokens {
  background: string;
  backgroundDeep: string;
  surface: string;
  hover: string;
  active: string;
  border: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  textActive: string;
  icon: string;
  iconActive: string;
  activeIndicator: string;
}

export interface KronaGreenTokens {
  default: string;
  hover: string;
  active: string;
  soft: string;
}

export interface KronaGoldTokens {
  default: string;
  hover: string;
  active: string;
  soft: string;
}

export interface KronaSuccessTokens {
  default: string;
  strong: string;
  soft: string;
  border: string;
  text: string;
}

export interface KronaWarningTokens {
  default: string;
  strong: string;
  soft: string;
  border: string;
  text: string;
}

export interface KronaDangerTokens {
  default: string;
  strong: string;
  soft: string;
  border: string;
  text: string;
}

export interface KronaInfoTokens {
  default: string;
  strong: string;
  soft: string;
  border: string;
  text: string;
}

export interface KronaAiTokens {
  primary: string;
  hover: string;
  soft: string;
  surface: string;
  border: string;
  text: string;
}

export interface KronaChartTokens {
  1: string;
  2: string;
  3: string;
  4: string;
  5: string;
  6: string;
  7: string;
  8: string;
  9: string;
  10: string;
}

export interface KronaScrollbarTokens {
  track: string;
  thumb: string;
  thumbHover: string;
}

export interface KronaShadowTokens {
  soft: string;
  medium: string;
  strong: string;
}

export interface KronaInputTokens {
  background: string;
  backgroundHover: string;
  backgroundDisabled: string;
  border: string;
  borderHover: string;
  borderFocus: string;
  text: string;
  placeholder: string;
  label: string;
}

export interface KronaTableTokens {
  background: string;
  header: string;
  headerText: string;
  row: string;
  rowHover: string;
  rowSelected: string;
  rowDisabled: string;
  divider: string;
  footer: string;
}

export interface KronaTopnavTokens {
  background: string;
  text: string;
  textHover: string;
  textActive: string;
  indicator: string;
  hover: string;
  border: string;
}

export interface KronaBadgeTokens {
  neutralBg: string;
  neutralText: string;
  neutralBorder: string;
  greenBg: string;
  greenText: string;
  greenBorder: string;
  goldBg: string;
  goldText: string;
  goldBorder: string;
  warningBg: string;
  warningText: string;
  warningBorder: string;
  dangerBg: string;
  dangerText: string;
  dangerBorder: string;
}

export interface KronaButtonTokens {
  primaryBg: string;
  primaryHover: string;
  primaryActive: string;
  primaryText: string;
  primaryDisabled: string;
  secondaryBg: string;
  secondaryHover: string;
  secondaryActive: string;
  secondaryText: string;
  secondaryBorder: string;
  goldBg: string;
  goldHover: string;
  goldActive: string;
  goldText: string;
}

export interface KronaThemeTokens {
  bg: KronaBgTokens;
  surface: KronaSurfaceTokens;
  text: KronaTextTokens;
  border: KronaBorderTokens;
  divider: KronaDividerTokens;
  sidebar: KronaSidebarTokens;
  green: KronaGreenTokens;
  gold: KronaGoldTokens;
  success: KronaSuccessTokens;
  warning: KronaWarningTokens;
  danger: KronaDangerTokens;
  info: KronaInfoTokens;
  ai: KronaAiTokens;
  chart: KronaChartTokens;
  scrollbar: KronaScrollbarTokens;
  shadow: KronaShadowTokens;
  overlay: string;
  input: KronaInputTokens;
  table: KronaTableTokens;
  topnav: KronaTopnavTokens;
  badge: KronaBadgeTokens;
  button: KronaButtonTokens;
}

export type KronaBreakpoint = 'sm' | 'md' | 'lg' | 'xl' | 'mobile';

export interface KronaBreakpoints {
  sm: string;
  md: string;
  lg: string;
  xl: string;
  mobile: string;
}

export interface KronaTouchTargets {
  min: string;
}

