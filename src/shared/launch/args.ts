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
  'host-rules',
  'proxy-auto-detect',
  'webrtc-ip-handling-policy',
  'force-webrtc-ip-handling-policy',
  'disable-non-proxied-udp',
  'disable-quic',
  'dns-over-https-mode',
  'disable-features',
  'enable-features',
  'disable-spoofing',
  'remote-debugging-address',
  'remote-debugging-pipe',
  'remote-allow-origins',
  'proxy-resolver-factory',
  'enable-quic'
])

export function sanitizeSwitches(text: string): { flags: string[]; rejected: string[] } {
  const flags: string[] = []
  const rejected: string[] = []
  for (const token of text.split(/\s+/).filter(Boolean)) {
    const name = token.replace(/^--/, '').split('=')[0].toLowerCase()
    if (!token.startsWith('--') || BLOCKED.has(name) || token.includes('@')) {
      rejected.push(token)
    } else {
      flags.push(token)
    }
  }
  return { flags, rejected }
}

export function checkPageAvoidsLoopback(args: string[], pageUrl: string): boolean {
  const bypass = args.find((arg) => arg.startsWith('--proxy-bypass-list='))?.slice('--proxy-bypass-list='.length)
  return bypass === '<-loopback>' && pageUrl.startsWith('chrome-extension://') && !pageUrl.includes('127.0.0.1')
}

export function buildLaunchArgs(input: {
  userDataDir: string
  fingerprint: Fingerprint
  proxyPort: number | null
  proxyToken?: string | null
  debugPort: number
  extensionDir: string
  extraSwitches: string
  headless: boolean
  sandbox: boolean
  startUrl: string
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
    const auth = input.proxyToken ? `silohaus:${encodeURIComponent(input.proxyToken)}@` : ''
    args.push(`--proxy-server=http://${auth}127.0.0.1:${input.proxyPort}`)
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
