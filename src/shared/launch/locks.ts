import { HOST_RESOLVER_RULES } from '../fingerprint/engine'

export interface LaunchLockInput {
  args: string[]
  proxyPort: number | null
  upstreamUrl?: string | null
  preferences?: Record<string, unknown> | null
  chromiumVerified?: boolean
  token?: string | null
}

export interface LaunchLockResult {
  ok: boolean
  failures: string[]
}

export function verifyLaunchLocks(input: LaunchLockInput): LaunchLockResult {
  if (input.proxyPort === null) {
    return input.chromiumVerified === false
      ? { ok: false, failures: ['The bundled fingerprint-chromium hash does not match chromium-version.json.'] }
      : { ok: true, failures: [] }
  }
  const failures: string[] = []
  const proxy = input.args.find((arg) => arg.startsWith('--proxy-server='))?.slice('--proxy-server='.length) ?? ''
  if (!proxyTargetsLoopback(proxy, input.proxyPort, input.token)) {
    failures.push(`--proxy-server must be http://127.0.0.1:${input.proxyPort}`)
  }
  if (!input.args.includes(`--host-resolver-rules=${HOST_RESOLVER_RULES}`)) {
    failures.push('--host-resolver-rules is missing the local DNS lock')
  }
  if (!input.args.includes('--proxy-bypass-list=<-loopback>')) failures.push('--proxy-bypass-list must be <-loopback>')
  if (!input.args.includes('--disable-quic')) failures.push('--disable-quic is missing')
  if (input.args.some((arg) => arg === '--enable-quic' || arg.startsWith('--enable-quic='))) failures.push('--enable-quic is set')
  if (!input.args.includes('--dns-over-https-mode=off')) failures.push('--dns-over-https-mode must be off')
  const features = input.args.find((arg) => arg.startsWith('--disable-features='))?.slice('--disable-features='.length).split(',') ?? []
  if (!features.includes('DnsOverHttps') || !features.includes('AsyncDns')) {
    failures.push('--disable-features must include DnsOverHttps and AsyncDns')
  }
  if (!input.args.includes('--webrtc-ip-handling-policy=disable_non_proxied_udp')) {
    failures.push('--webrtc-ip-handling-policy must disable non-proxied UDP')
  }
  const upstream = input.upstreamUrl ?? ''
  if (upstream.startsWith('socks5://') || upstream.startsWith('socks4://')) {
    failures.push('SOCKS upstream must use socks5h:// or socks4a:// so the proxy resolves hostnames')
  }
  if (upstream && !/^(https?|socks5h|socks4a):\/\//.test(upstream)) {
    failures.push('The upstream proxy URL is not a supported scheme')
  }
  if (input.preferences) {
    const doh = input.preferences.dns_over_https as { mode?: string } | undefined
    const webrtc = input.preferences.webrtc as { ip_handling_policy?: string } | undefined
    const asyncDns = input.preferences.async_dns as { enabled?: boolean } | undefined
    if (doh?.mode !== 'off') failures.push('Preferences dns_over_https.mode is not off')
    if (webrtc?.ip_handling_policy !== 'disable_non_proxied_udp') failures.push('Preferences WebRTC policy does not match the launch lock')
    if (asyncDns?.enabled !== false) failures.push('Preferences async_dns is not disabled')
  }
  if (input.chromiumVerified === false) failures.push('The bundled fingerprint-chromium hash does not match chromium-version.json.')
  return { ok: failures.length === 0, failures }
}

function proxyTargetsLoopback(value: string, port: number, token?: string | null): boolean {
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:') return false
    if (url.hostname !== '127.0.0.1') return false
    if (url.port !== String(port)) return false
    if (token && url.password !== token && url.username !== token) return false
    return true
  } catch {
    return false
  }
}
