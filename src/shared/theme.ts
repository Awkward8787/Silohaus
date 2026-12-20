export interface ThemeTokens {
  bg: string
  sidebar: string
  surface: string
  surface2: string
  ink: string
  secondary: string
  muted: string
  line: string
  lineStrong: string
  accent: string
  accentHover: string
  accentPressed: string
  accentInk: string
  ok: string
  warn: string
  bad: string
  idle: string
  focus: string
}

export const themes: Record<'light' | 'dark', ThemeTokens> = {
  light: {
    bg: '#F8FAFC',
    sidebar: '#F1F4F9',
    surface: '#FFFFFF',
    surface2: '#F8FAFC',
    ink: '#0B0F17',
    secondary: '#334155',
    muted: '#475569',
    line: '#E2E8F0',
    lineStrong: '#64748B',
    accent: '#2563EB',
    accentHover: '#1D4ED8',
    accentPressed: '#1E40AF',
    accentInk: '#FFFFFF',
    ok: '#047857',
    warn: '#B45309',
    bad: '#B91C1C',
    idle: '#475569',
    focus: '#2563EB'
  },
  dark: {
    bg: '#0A0C10',
    sidebar: '#0E1118',
    surface: '#121722',
    surface2: '#181E2B',
    ink: '#F2F5FA',
    secondary: '#B8C4D9',
    muted: '#8B98AE',
    line: '#1E2636',
    lineStrong: '#6D7C96',
    accent: '#4F8BFF',
    accentHover: '#6EA0FF',
    accentPressed: '#3B76F0',
    accentInk: '#0A0C10',
    ok: '#6EE7B7',
    warn: '#F5C16C',
    bad: '#FFB4B4',
    idle: '#8B98AE',
    focus: '#4F8BFF'
  }
}

export function themeStyle(tokens: ThemeTokens): Record<string, string> {
  return {
    '--bg': tokens.bg,
    '--sidebar': tokens.sidebar,
    '--surface': tokens.surface,
    '--surface-2': tokens.surface2,
    '--ink': tokens.ink,
    '--secondary': tokens.secondary,
    '--muted': tokens.muted,
    '--line': tokens.line,
    '--line-strong': tokens.lineStrong,
    '--accent': tokens.accent,
    '--accent-hover': tokens.accentHover,
    '--accent-pressed': tokens.accentPressed,
    '--accent-ink': tokens.accentInk,
    '--ok': tokens.ok,
    '--warn': tokens.warn,
    '--bad': tokens.bad,
    '--idle': tokens.idle,
    '--focus': tokens.focus
  }
}

function channel(hex: string, index: number): number {
  return parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16)
}

function linear(value: number): number {
  const c = value / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

export function contrast(a: string, b: string): number {
  const lum = (hex: string) =>
    0.2126 * linear(channel(hex, 0)) + 0.7152 * linear(channel(hex, 1)) + 0.0722 * linear(channel(hex, 2))
  const high = Math.max(lum(a), lum(b))
  const low = Math.min(lum(a), lum(b))
  return (high + 0.05) / (low + 0.05)
}
