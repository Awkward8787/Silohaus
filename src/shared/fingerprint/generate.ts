import versionFile from '../../../chromium-version.json'
import type { ClientHints, Fingerprint, OsKind } from '../types'
import { fingerprintSeedFrom } from './engine'
import { CORES, FONTS, OS_VERSIONS, RAM_GB, SCREENS, WEBGL, chromeDeviceMemory } from './catalog'

export const CHROME_FULL_VERSION = versionFile.version

const GREASE_CHARS = [' ', '(', ':', '-', '.', '/', ')', ';', '=', '?', '_']
const GREASE_VERSIONS = ['8', '99', '24']
const ORDERS: Array<[number, number, number]> = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0]
]

export function chromeBrands(fullVersion: string): Pick<ClientHints, 'brands' | 'fullVersionList' | 'fullVersion'> {
  const major = Number(fullVersion.split('.')[0])
  const grease = `Not${GREASE_CHARS[major % GREASE_CHARS.length]}A${GREASE_CHARS[(major + 1) % GREASE_CHARS.length]}Brand`
  const greaseMajor = GREASE_VERSIONS[major % GREASE_VERSIONS.length]
  const majorList = [
    { brand: grease, version: greaseMajor },
    { brand: 'Chromium', version: String(major) },
    { brand: 'Google Chrome', version: String(major) }
  ]
  const fullList = [
    { brand: grease, version: `${greaseMajor}.0.0.0` },
    { brand: 'Chromium', version: fullVersion },
    { brand: 'Google Chrome', version: fullVersion }
  ]
  const order = ORDERS[major % ORDERS.length]
  // Chromium writes shuffled[order[i]] = original[i]
  const place = <T,>(list: T[]): T[] => {
    const next = new Array<T>(list.length)
    order.forEach((slot, index) => {
      next[slot] = list[index]
    })
    return next
  }
  return { brands: place(majorList), fullVersionList: place(fullList), fullVersion }
}

export function alignUserAgent(userAgent: string, chromeVersion: string): string {
  return userAgent.replace(/Chrome\/[\d.]+/, `Chrome/${chromeVersion}`)
}

export function hashSeed(seed: string): number {
  let hash = 2166136261
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pick<T>(rng: () => number, list: T[]): T {
  return list[Math.floor(rng() * list.length)]
}

export function languagesFor(locale: string): string[] {
  const base = locale.split('-')[0]
  return base && base !== locale ? [locale, base] : [locale]
}

export function userAgentMatches(actual: string, expected: { userAgent: string; brand?: string }): boolean {
  if (!actual || !expected.userAgent) return false
  const major = expected.userAgent.match(/Chrome\/(\d+)/)?.[1]
  if (!major || !new RegExp(`Chrome/${major}\\.`).test(actual)) return false
  if (expected.userAgent.includes('Windows NT') && !actual.includes('Windows NT')) return false
  if (expected.userAgent.includes('Macintosh') && !actual.includes('Macintosh')) return false
  if (expected.brand === 'Edge' && !/Edg\/\d/.test(actual)) return false
  return true
}

export function userAgentFor(os: OsKind, chromeVersion: string): string {
  const platform =
    os === 'windows' ? 'Windows NT 10.0; Win64; x64' : 'Macintosh; Intel Mac OS X 10_15_7'
  return `Mozilla/5.0 (${platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`
}

export function hostFingerprintOs(platform = typeof process !== 'undefined' ? process.platform : ''): OsKind {
  if (platform === 'darwin') return 'macos-arm'
  if (!platform && typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform)) return 'macos-arm'
  return 'windows'
}

export function canonicalOs(os: OsKind): OsKind {
  return os === 'macos-intel' ? 'macos-arm' : os
}

export function generateFingerprint(input: {
  os: OsKind
  osVersion?: string
  seed?: string
  chromeVersion?: string
}): Fingerprint {
  const os = canonicalOs(input.os)
  const seed = input.seed ?? cryptoRandom()
  const rng = mulberry32(hashSeed(`${os}:${seed}`))
  const versions = OS_VERSIONS[os]
  const version = versions.find((item) => item.id === input.osVersion) ?? versions[versions.length - 1]
  const chromeVersion = input.chromeVersion ?? CHROME_FULL_VERSION
  const screen = pick(rng, SCREENS[os])
  const webgl = pick(rng, WEBGL[os])
  const cores = pick(rng, CORES[os])
  const ramGb = pick(rng, RAM_GB[os])
  const mac = os !== 'windows'
  const brands = chromeBrands(chromeVersion)
  return {
    os,
    osVersion: version.id,
    seed,
    fingerprintSeed: fingerprintSeedFrom(seed),
    brand: 'Chrome',
    brandVersion: versionFile.version,
    spoofCanvas: true,
    spoofAudio: true,
    spoofGpu: true,
    spoofFonts: true,
    spoofClientRects: true,
    blockUnproxiedUdp: true,
    userAgent: userAgentFor(os, chromeVersion),
    chromeVersion,
    clientHints: {
      ...brands,
      platform: mac ? 'macOS' : 'Windows',
      platformVersion: version.platformVersion,
      architecture: mac ? 'arm' : 'x86',
      bitness: '64',
      model: '',
      mobile: false,
      wow64: false
    },
    locale: 'en-US',
    localeMode: 'ip',
    languages: ['en-US', 'en'],
    timezone: '',
    timezoneMode: 'ip',
    geolocationMode: 'ip',
    latitude: null,
    longitude: null,
    screen,
    cores,
    ramGb,
    deviceMemory: chromeDeviceMemory(ramGb),
    webglVendor: webgl.vendor,
    webglRenderer: webgl.renderer,
    canvasNoise: false,
    audioNoise: false,
    clientRectsNoise: false,
    webrtc: 'disable-udp',
    fonts: [...FONTS[os]],
    videoIn: rng() > 0.2 ? 1 : 0,
    audioIn: 1,
    audioOut: 1,
    platform: mac ? 'MacIntel' : 'Win32',
    maxTouchPoints: 0
  }
}

function cryptoRandom(): string {
  const bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

const COUNTRY_LOCALE: Record<string, string> = {
  US: 'en-US',
  GB: 'en-GB',
  DE: 'de-DE',
  FR: 'fr-FR',
  ES: 'es-ES',
  IT: 'it-IT',
  BR: 'pt-BR',
  PT: 'pt-PT',
  NL: 'nl-NL',
  PL: 'pl-PL',
  RU: 'ru-RU',
  JP: 'ja-JP',
  KR: 'ko-KR',
  CN: 'zh-CN',
  TW: 'zh-TW',
  IN: 'en-IN',
  CA: 'en-CA',
  AU: 'en-AU',
  MX: 'es-MX',
  SE: 'sv-SE',
  TR: 'tr-TR',
  UA: 'uk-UA'
}

export function localeForCountry(country: string | null | undefined): string | null {
  if (!country) return null
  const code = country.trim().toUpperCase()
  if (!code) return null
  if (COUNTRY_LOCALE[code]) return COUNTRY_LOCALE[code]
  return /^[A-Z]{2}$/.test(code) ? `en-${code}` : null
}

export interface LaunchContext {
  proxyTimezone?: string | null
  proxyLatitude?: number | null
  proxyLongitude?: number | null
  proxyCountry?: string | null
  systemTimezone: string
  systemLocale: string
  chromeVersion: string
  proxied?: boolean
}

export interface ResolvedLaunch {
  fingerprint: Fingerprint
  warnings: string[]
  geoSyncBlocked: boolean
}

export function resolveLaunchFingerprint(fp: Fingerprint, ctx: LaunchContext): ResolvedLaunch {
  const warnings: string[] = []
  let geoSyncBlocked = false
  const next: Fingerprint = {
    ...fp,
    chromeVersion: ctx.chromeVersion,
    userAgent: alignUserAgent(fp.userAgent, ctx.chromeVersion),
    clientHints: {
      ...fp.clientHints,
      ...chromeBrands(ctx.chromeVersion),
      architecture: fp.os === 'windows' ? fp.clientHints.architecture || 'x86' : 'arm'
    }
  }
  const expectedFonts = new Set(FONTS[canonicalOs(next.os)])
  const overlap = next.fonts.filter((font) => expectedFonts.has(font)).length
  if (next.fonts.length > 0 && overlap / next.fonts.length < 0.5) {
    warnings.push('The font list does not match this profile’s operating system. Sites can see a cross-OS font mismatch.')
  }
  if (next.timezoneMode === 'manual') {
    if (!next.timezone) {
      if (ctx.proxied) {
        warnings.push('No manual timezone is set. This computer’s timezone will not be used.')
        geoSyncBlocked = true
      } else {
        warnings.push('No manual timezone is set. The system timezone will be used.')
        next.timezone = ctx.systemTimezone
      }
    }
  } else if (next.timezoneMode === 'system') {
    next.timezone = ctx.systemTimezone
  } else if (ctx.proxyTimezone) {
    next.timezone = ctx.proxyTimezone
  } else if (ctx.proxied) {
    next.timezone = ''
    warnings.push('The proxy did not report a timezone. This computer’s timezone will not be used.')
    geoSyncBlocked = true
  } else {
    next.timezone = ctx.systemTimezone
    warnings.push('The proxy did not report a timezone. The system timezone will be used.')
  }
  if (next.localeMode === 'manual') {
    if (!next.locale && ctx.proxied) {
      warnings.push('No manual language is set. This computer’s language will not be used.')
      geoSyncBlocked = true
    } else {
      next.locale = next.locale || ctx.systemLocale
    }
  } else if (next.localeMode === 'system') {
    next.locale = ctx.systemLocale
  } else if (ctx.proxied) {
    const locale = localeForCountry(ctx.proxyCountry)
    if (!locale) {
      next.locale = ''
      warnings.push('The proxy did not report a language. This computer’s language will not be used.')
      geoSyncBlocked = true
    } else {
      next.locale = locale
    }
  } else {
    next.locale = localeForCountry(ctx.proxyCountry) ?? ctx.systemLocale
  }
  next.languages = next.locale ? languagesFor(next.locale) : []
  if (next.geolocationMode === 'ip') {
    next.latitude = ctx.proxyLatitude ?? null
    next.longitude = ctx.proxyLongitude ?? null
  } else if (next.geolocationMode === 'system') {
    next.latitude = null
    next.longitude = null
  }
  return { fingerprint: next, warnings, geoSyncBlocked }
}
