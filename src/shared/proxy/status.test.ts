import { describe, expect, it } from 'vitest'
import { FRESH_MS, freshnessLabel, proxyFreshness } from './status'

describe('proxyFreshness', () => {
  const now = 1_000_000
  it('is grey when missing or older than five minutes', () => {
    expect(proxyFreshness(null, now)).toBe('unchecked')
    expect(proxyFreshness({ ok: true, checkedAt: now - FRESH_MS }, now)).toBe('stale')
  })
  it('is green only for a recent success and red for a failure', () => {
    expect(proxyFreshness({ ok: true, checkedAt: now - 1000 }, now)).toBe('verified')
    expect(proxyFreshness({ ok: false, checkedAt: now - 1000 }, now)).toBe('failed')
  })
  it('pairs every state with a word', () => {
    expect(freshnessLabel('verified')).toBe('Verified')
    expect(freshnessLabel('stale')).toBe('Stale')
  })
})
