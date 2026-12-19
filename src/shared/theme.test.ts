import { describe, expect, it } from 'vitest'
import { contrast, themes } from './theme'

const pairs = (mode: 'light' | 'dark') => {
  const t = themes[mode]
  return [
    [t.ink, t.surface],
    [t.ink, t.bg],
    [t.ink, t.sidebar],
    [t.muted, t.surface],
    [t.muted, t.bg],
    [t.muted, t.sidebar],
    [t.accentInk, t.accent],
    [t.ok, t.surface],
    [t.warn, t.surface],
    [t.bad, t.surface],
    [t.idle, t.surface]
  ]
}

describe('theme contrast', () => {
  it('keeps text pairs at or above 4.5:1 in both themes', () => {
    for (const mode of ['light', 'dark'] as const) {
      for (const [fg, bg] of pairs(mode)) {
        expect(contrast(fg, bg), `${mode} ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })
})
