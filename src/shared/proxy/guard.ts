import type { GuardMode, ProxyRequirement } from '../types'

export interface GuardInput {
  globalRequired: boolean
  globalMode: GuardMode
  profileOverride: ProxyRequirement
  hasProxy: boolean
  checkOk: boolean | null
  checkDetail?: string
  launchAnyway: boolean
}

export interface GuardDecision {
  action: 'allow' | 'block' | 'confirm'
  message?: string
}

export function proxyRequired(globalRequired: boolean, override: ProxyRequirement): boolean {
  if (override === 'on') return true
  if (override === 'off') return false
  return globalRequired
}

export function decideGuard(input: GuardInput): GuardDecision {
  if (!proxyRequired(input.globalRequired, input.profileOverride)) return { action: 'allow' }
  if (!input.hasProxy) {
    return finish(input.globalMode, input.launchAnyway, 'No proxy is assigned, so the launch stays closed.')
  }
  if (input.checkOk !== true) {
    const detail = input.checkDetail ? ` ${input.checkDetail}` : ''
    return finish(
      input.globalMode,
      input.launchAnyway,
      `The proxy did not pass the check.${detail} Launch stays closed so traffic is not sent from this computer’s own IP.`
    )
  }
  return { action: 'allow' }
}

const DNS_STOPS_LAUNCH = new Set(['leak', 'warning', 'unreachable'])

export function launchGate(input: GuardInput & { dnsVerdict?: string | null; dnsDetail?: string; checkThrew?: boolean }): GuardDecision {
  const dnsStops = Boolean(input.dnsVerdict && DNS_STOPS_LAUNCH.has(input.dnsVerdict))
  const thrown = input.checkThrew === true
  if (!dnsStops && !thrown) return decideGuard(input)
  const detail =
    input.dnsDetail ||
    input.checkDetail ||
    (thrown ? 'The proxy check did not finish, so this is not a pass.' : 'The DNS check did not pass.')
  return decideGuard({
    ...input,
    checkOk: false,
    checkDetail: detail
  })
}

function finish(mode: GuardMode, launchAnyway: boolean, message: string): GuardDecision {
  if (mode === 'warn') {
    if (launchAnyway) return { action: 'allow' }
    return { action: 'confirm', message }
  }
  return { action: 'block', message }
}
