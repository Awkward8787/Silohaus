import { fingerprintFlags, HOST_RESOLVER_RULES } from '../fingerprint/engine'
import type { Fingerprint } from '../types'

const BLOCKED = [
  /^--enable-automation$/,
  /^--proxy-server=/,
  /^--user-data-dir=/,
  /^--remote-debugging-port=/,
  /^--fingerprint(=|$)/,
  /^--host-resolver-rules=/,
  /^--disable-non-proxied-udp$/,
  /^--disable-spoofing=/
]

export function sanitizeSwitches(text: string): { flags: string[]; rejected: string[] } {
  const flags: string[] = []
  const rejected: string[] = []
  for (const token of text.split(/\s+/).filter(Boolean)) {
    if (!token.startsWith('--') || BLOCKED.some((pattern) => pattern.test(token)) || token.includes('@')) {
      rejected.push(token)
    } else {
      flags.push(token)
    }
  }
  return { flags, rejected }
}

export function buildLaunchArgs(input: {
  userDataDir: string
  fingerprint: Fingerprint
  proxyPort: number | null
  debugPort: number
  extensionDir: string
  extraSwitches: string
  headless: boolean
  sandbox: boolean
  startUrl: string
}): string[] {
  const { fingerprint } = input
  const args = [
    `--user-data-dir=${input.userDataDir}`,
    `--remote-debugging-port=${input.debugPort}`,
    ...fingerprintFlags(fingerprint, {
      timezone: fingerprint.timezone,
      locale: fingerprint.locale || 'en-US',
      languages: fingerprint.languages.length ? fingerprint.languages : [fingerprint.locale || 'en-US']
    }),
    `--window-size=${fingerprint.screen.width},${fingerprint.screen.height}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    '--hide-crash-restore-bubble',
    '--disable-blink-features=AutomationControlled'
  ]
  if (input.extensionDir) args.push(`--load-extension=${input.extensionDir}`)
  if (input.proxyPort !== null) {
    args.push(`--proxy-server=http://127.0.0.1:${input.proxyPort}`)
    args.push(`--host-resolver-rules=${HOST_RESOLVER_RULES}`)
    args.push('--proxy-bypass-list=<-loopback>')
  }
  if (input.headless) args.push('--headless=new')
  if (!input.sandbox) args.push('--no-sandbox')
  args.push(...sanitizeSwitches(input.extraSwitches).flags)
  args.push(input.startUrl)
  return args
}

export function argsLeakSecret(args: string[], secret: string): boolean {
  if (!secret) return false
  return args.some((arg) => arg.includes(secret))
}
