import type { EngineBrand, Fingerprint, OsKind } from '../types'
import { OS_VERSIONS } from './catalog'

export const FINGERPRINT_ENGINE_VERSION = '148.0.7778.215'
export const FINGERPRINT_ENGINE_LABEL = `fingerprint-chromium ${FINGERPRINT_ENGINE_VERSION}`
export const HOST_RESOLVER_RULES = 'MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'

export type { EngineBrand }
export type EnginePlatform = 'windows' | 'macos' | 'linux'

export const SUPPORTED_ENGINE_BRANDS: ReadonlySet<EngineBrand> = new Set(['Chrome', 'Edge', 'Opera', 'Vivaldi'])

/**
 * Documents what fingerprint-chromium 148.0.7778.215 enforces natively in C++,
 * what Silohaus applies via CDP, and what the upstream engine does not expose switches for.
 */
export const ENGINE_CAPABILITIES = {
  nativeSwitches: [
    'fingerprintSeed',
    'platform',
    'platformVersion',
    'brand',
    'brandVersion',
    'hardwareConcurrency',
    'screenWidth',
    'screenHeight',
    'deviceScaleFactor',
    'timezone',
    'locale',
    'languages',
    'webrtcIpHandlingPolicy',
    'disableSpoofing(canvas,audio,gpu,font,clientrects)'
  ],
  cdpOverrides: ['deviceMetrics', 'geolocation'],
  unsupportedByEngine: [
    'customGpuVendorRenderer (removed in fingerprint-chromium 144+; GPU is seed-derived on Linux only)',
    'customDeviceMemory (derived solely from --fingerprint seed)',
    'customFontList (seed-derived; can only disable via --disable-spoofing=font)',
    'mediaDevicesCount (videoIn/audioIn/audioOut)',
    'maxTouchPoints',
    'webrtcPublicIpOverride',
    'customDnsServer',
    'androidProfiles',
    'portScanProtection'
  ]
} as const

/** fingerprint-chromium 148 reports deviceMemory 8 only when the seed is divisible by 3. */
export function alignDeviceMemorySeed(value: number): number {
  let seed = value >>> 0
  if (seed === 0) seed = 3
  const remainder = seed % 3
  if (remainder === 0) return seed
  const bumped = seed + (3 - remainder)
  if (bumped <= 0xffff_ffff) return bumped
  const trimmed = seed - remainder
  return trimmed === 0 ? 3 : trimmed
}

export function fingerprintSeedFrom(text: string): number {
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return alignDeviceMemorySeed(hash >>> 0)
}

export function newFingerprintSeed(): number {
  const bytes = new Uint32Array(1)
  globalThis.crypto.getRandomValues(bytes)
  return alignDeviceMemorySeed(bytes[0] ?? 1)
}

export function enginePlatform(os: OsKind): EnginePlatform {
  if (os === 'windows') return 'windows'
  if (os === 'macos-intel' || os === 'macos-arm') return 'macos'
  return 'linux'
}

/**
 * Maps Windows NT build numbers (e.g. 10.0.22631) to Chrome's real Client Hints
 * platformVersion (e.g. 15.0.0 for Windows 11, 10.0.0 for Windows 10, 19.0.0 for Win11 24H2).
 */
export function platformVersionForEngine(fp: Pick<Fingerprint, 'os' | 'osVersion' | 'clientHints'>): string {
  const catalogMatch = OS_VERSIONS[fp.os]?.find((item) => item.id === fp.osVersion)
  if (catalogMatch) return catalogMatch.platformVersion
  if (fp.os === 'windows') {
    const raw = fp.osVersion || fp.clientHints?.platformVersion || ''
    const build = Number(raw.split('.')[2])
    if (Number.isFinite(build) && build >= 26100) return '19.0.0'
    if (Number.isFinite(build) && build >= 22000) return '15.0.0'
    if (Number.isFinite(build) && build >= 10240) return '10.0.0'
    return fp.clientHints?.platformVersion || raw
  }
  return fp.clientHints?.platformVersion || fp.osVersion || ''
}

export function engineBrand(brand: EngineBrand | string | undefined): EngineBrand {
  if (brand && SUPPORTED_ENGINE_BRANDS.has(brand as EngineBrand)) return brand as EngineBrand
  return 'Chrome'
}

export function engineSeed(fp: Pick<Fingerprint, 'fingerprintSeed' | 'seed'>): number {
  if (typeof fp.fingerprintSeed === 'number' && fp.fingerprintSeed > 0 && fp.fingerprintSeed <= 0xffff_ffff) {
    return alignDeviceMemorySeed(fp.fingerprintSeed)
  }
  return fingerprintSeedFrom(fp.seed || 'silohaus')
}

export function disableSpoofingList(fp: Partial<Fingerprint>): string[] {
  const disabled: string[] = []
  if (fp.spoofCanvas === false) disabled.push('canvas')
  if (fp.spoofAudio === false) disabled.push('audio')
  if (fp.spoofGpu === false) disabled.push('gpu')
  if (fp.spoofFonts === false) disabled.push('font')
  if (fp.spoofClientRects === false) disabled.push('clientrects')
  return disabled
}

export function blocksUnproxiedUdp(fp: Partial<Fingerprint>, proxied = false): boolean {
  if (proxied) return true
  if (fp.webrtc === 'disabled' || fp.webrtc === 'disable-udp') return true
  if (fp.blockUnproxiedUdp === false || fp.webrtc === 'real') return false
  return true
}

export function fingerprintFlags(
  fp: Fingerprint,
  resolved: { timezone: string; locale: string; languages: string[] },
  options?: { proxied?: boolean }
): string[] {
  const flags = [
    `--fingerprint=${engineSeed(fp)}`,
    `--fingerprint-platform=${enginePlatform(fp.os)}`,
    `--fingerprint-brand=${engineBrand(fp.brand)}`,
    `--fingerprint-hardware-concurrency=${fp.cores}`,
    `--fingerprint-screen-width=${fp.screen.width}`,
    `--fingerprint-screen-height=${fp.screen.height}`,
    `--fingerprint-device-scale-factor=${fp.screen.scale}`
  ]
  if (fp.screen.scale > 0) flags.push(`--force-device-scale-factor=${fp.screen.scale}`)
  const platformVersion = platformVersionForEngine(fp)
  if (platformVersion) flags.push(`--fingerprint-platform-version=${platformVersion}`)
  if (fp.brandVersion) flags.push(`--fingerprint-brand-version=${fp.brandVersion}`)
  if (resolved.timezone) flags.push(`--timezone=${resolved.timezone}`)
  const lang = resolved.locale || resolved.languages[0]
  if (lang) {
    flags.push(`--lang=${lang}`)
    flags.push(`--accept-lang=${resolved.languages.length ? resolved.languages.join(',') : lang}`)
  }
  if (blocksUnproxiedUdp(fp, options?.proxied)) {
    flags.push('--webrtc-ip-handling-policy=disable_non_proxied_udp')
  } else {
    flags.push('--webrtc-ip-handling-policy=default')
  }
  const disabled = disableSpoofingList(fp)
  if (disabled.length) flags.push(`--disable-spoofing=${disabled.join(',')}`)
  return flags
}
