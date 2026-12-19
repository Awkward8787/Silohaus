import { fingerprintFlags, HOST_RESOLVER_RULES } from '../fingerprint/engine'
import type { Fingerprint } from '../types'

const BLOCKED = new Set([
  'enable-automation',
  'proxy-server',
  'no-proxy-server',
  'proxy-bypass-list',
  'proxy-pac-url',
  'user-data-dir',
  'remote-debugging-port',
  'fingerprint',
  'host-resolver-rules',
  'force-webrtc-ip-handling-policy',
  'disable-non-proxied-udp',
  'disable-quic',
  'dns-over-https-mode',
  'disable-features',
  'enable-features',
  'disable-spoofing'
])

export function sanitizeSwitches(text: string): { flags: string[]; rejected: string[] } {
  const flags: string[] = []
  const rejected: string[] = []
  for (const token of text.split(/\s+/).filter(Boolean)) {
    const name = token.replace(/^--/, '').split('=')[0]
    if (!token.startsWith('--') || BLOCKED.has(name) || token.includes('@')) {
      rejected.push(token)
    } else {
      flags.push(token)
    }
  }
  return { flags, rejected }
}

export function checkPageBypass(apiPort: number): string {
  return `127.0.0.1:${apiPort}`
}

export function checkPageStaysLocal(args: string[], pageUrl: string): boolean {
  const bypass = args.find((arg) => arg.startsWith('--proxy-bypass-list='))?.slice('--proxy-bypass-list='.length)
  if (!bypass || bypass.includes('<-loopback>')) return false
  const url = new URL(pageUrl)
  return url.hostname === '127.0.0.1' && bypass === `${url.hostname}:${url.port}`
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
  apiPort?: number
}): string[] {
  const { fingerprint } = input
  const proxied = input.proxyPort !== null
  const features = ['DnsOverHttps', 'AsyncDns']
  if (fingerprint.webrtc === 'disabled') features.push('WebRTC')
  const args = [
    `--user-data-dir=${input.userDataDir}`,
    `--remote-debugging-port=${input.debugPort}`,
    ...fingerprintFlags(
      fingerprint,
      {
        timezone: fingerprint.timezone,
        locale: fingerprint.locale,
        languages: fingerprint.languages
      },
      { proxied }
    ),
    `--window-size=${fingerprint.screen.width},${fingerprint.screen.height}`,
    '--disable-quic',
    '--disable-background-networking',
    `--disable-features=${features.join(',')}`,
    '--dns-over-https-mode=off',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    '--hide-crash-restore-bubble',
    '--disable-blink-features=AutomationControlled'
  ]
  if (input.extensionDir) args.push(`--load-extension=${input.extensionDir}`)
  if (proxied) {
    const apiPort = input.apiPort ?? 58888
    args.push(`--proxy-server=http://127.0.0.1:${input.proxyPort}`)
    args.push(`--host-resolver-rules=${HOST_RESOLVER_RULES}`)
    args.push(`--proxy-bypass-list=${checkPageBypass(apiPort)}`)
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
