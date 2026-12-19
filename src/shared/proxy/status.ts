import type { ProxyFreshness } from '../types'

export const FRESH_MS = 5 * 60 * 1000

export function proxyFreshness(
  check: { ok: boolean; checkedAt: number } | null,
  now: number
): ProxyFreshness {
  if (!check) return 'unchecked'
  if (!check.ok) return 'failed'
  return now - check.checkedAt < FRESH_MS ? 'verified' : 'stale'
}

export function freshnessLabel(kind: ProxyFreshness): string {
  switch (kind) {
    case 'verified':
      return 'Verified'
    case 'failed':
      return 'Failed'
    case 'stale':
      return 'Stale'
    case 'unchecked':
      return 'Unchecked'
  }
}
