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

export function launchGate(
  input: GuardInput & {
    dnsVerdict?: string | null
    dnsDetail?: string
    checkThrew?: boolean
    locksOk?: boolean
    locksDetail?: string
    directLookupFailed?: boolean
  }
): GuardDecision {
  if (input.locksOk === false) {
    return {
      action: 'block',
      message: input.locksDetail || 'The launch locks did not pass, so the window stays closed.'
    }
  }
  const required = proxyRequired(input.globalRequired, input.profileOverride)
  if (required && input.directLookupFailed && !(input.locksOk === true && input.launchAnyway)) {
    return {
      action: 'block',
      message: 'The direct IP could not be read. Launch stays closed until that check succeeds, or you confirm launch anyway after the locks pass.'
    }
  }
  if (input.dnsVerdict === 'leak') {
    return { action: 'block', message: input.dnsDetail || 'DNS is leaving this computer. Launch stays closed.' }
  }
  if (input.checkThrew === true) {
    return decideGuard({
      ...input,
      checkOk: false,
      checkDetail: input.checkDetail || 'The proxy check did not finish, so this is not a pass.'
    })
  }
  return decideGuard(input)
}

function finish(mode: GuardMode, launchAnyway: boolean, message: string): GuardDecision {
  if (mode === 'warn') {
    if (launchAnyway) return { action: 'allow' }
    return { action: 'confirm', message }
  }
  return { action: 'block', message }
}
