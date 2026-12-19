export interface ThemeTokens {
  bg: string
  sidebar: string
  surface: string
  surface2: string
  ink: string
  muted: string
  line: string
  accent: string
  accentInk: string
  ok: string
  warn: string
  bad: string
  idle: string
  focus: string
}

export const themes: Record<'light' | 'dark', ThemeTokens> = {
  light: {
    bg: '#f3f1eb',
    sidebar: '#ebe6dc',
    surface: '#fffcf8',
    surface2: '#f7f4ee',
    ink: '#1c1915',
    muted: '#5c564c',
    line: '#e3ddd3',
    accent: '#1f4d3a',
    accentInk: '#ffffff',
    ok: '#0e5c34',
    warn: '#7a4206',
    bad: '#8e2424',
    idle: '#5c564c',
    focus: '#1f4d3a'
  },
  dark: {
    bg: '#12110f',
    sidebar: '#171614',
    surface: '#1c1b18',
    surface2: '#24221e',
    ink: '#f4efe6',
    muted: '#d2cbc0',
    line: '#3a362f',
    accent: '#e7c8a0',
    accentInk: '#1c140c',
    ok: '#9ed8b4',
    warn: '#f0c27a',
    bad: '#f3b2ac',
    idle: '#d2cbc0',
    focus: '#e7c8a0'
  }
}

export function themeStyle(tokens: ThemeTokens): Record<string, string> {
  return {
    '--bg': tokens.bg,
    '--sidebar': tokens.sidebar,
    '--surface': tokens.surface,
    '--surface-2': tokens.surface2,
    '--ink': tokens.ink,
    '--muted': tokens.muted,
    '--line': tokens.line,
    '--accent': tokens.accent,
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
