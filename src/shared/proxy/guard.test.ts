import { describe, expect, it } from 'vitest'
import { decideGuard, launchGate } from './guard'

const base = {
  globalRequired: true,
  globalMode: 'block' as const,
  profileOverride: 'inherit' as const,
  hasProxy: true,
  checkOk: true,
  launchAnyway: false
}

describe('decideGuard', () => {
  it('allows a passing proxy and a profile that turns the guard off', () => {
    expect(decideGuard(base).action).toBe('allow')
    expect(decideGuard({ ...base, profileOverride: 'off', hasProxy: false, checkOk: false }).action).toBe('allow')
  })

  it('blocks a failed proxy even if launch anyway is set', () => {
    const decision = decideGuard({ ...base, checkOk: false, checkDetail: 'Auth failed.', launchAnyway: true })
    expect(decision.action).toBe('block')
    expect(decision.message).toMatch(/Auth failed/)
  })

  it('asks before launching in warn mode, then allows the confirmed launch', () => {
    expect(decideGuard({ ...base, globalMode: 'warn', hasProxy: false }).action).toBe('confirm')
    expect(decideGuard({ ...base, globalMode: 'warn', hasProxy: false, launchAnyway: true }).action).toBe('allow')
  })

  it('does nothing when the global guard is off and the profile inherits it', () => {
    expect(decideGuard({ ...base, globalRequired: false, checkOk: false }).action).toBe('allow')
    expect(decideGuard({ ...base, globalRequired: false, profileOverride: 'on', checkOk: false }).action).toBe('block')
    expect(launchGate({ ...base, dnsVerdict: 'leak', dnsDetail: 'Resolver is this computer.' }).action).toBe('block')
    expect(launchGate({ ...base, dnsVerdict: 'warning', launchAnyway: true }).action).toBe('block')
    expect(launchGate({ ...base, dnsVerdict: 'unreachable', launchAnyway: true }).action).toBe('block')
    expect(launchGate({ ...base, checkOk: true, checkThrew: true, launchAnyway: true, checkDetail: 'timeout' }).action).toBe('block')
    expect(launchGate({ ...base, globalMode: 'warn', dnsVerdict: 'warning', launchAnyway: false }).action).toBe('confirm')
  })
})
