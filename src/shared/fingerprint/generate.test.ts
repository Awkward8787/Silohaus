import { describe, expect, it } from 'vitest'
import { chromeDeviceMemory } from './catalog'
import {
  CHROME_FULL_VERSION,
  userAgentMatches,
  alignUserAgent,
  chromeBrands,
  generateFingerprint,
  localeForCountry,
  resolveLaunchFingerprint
} from './generate'

describe('chrome brands', () => {
  it('matches the Chromium grease order for Chrome 159', () => {
    const brands = chromeBrands('159.0.8154.112')
    expect(brands.brands.map((item) => item.brand)).toEqual(['Google Chrome', 'Not/A)Brand', 'Chromium'])
    expect(brands.brands.find((item) => item.brand === 'Not/A)Brand')?.version).toBe('8')
    expect(brands.fullVersionList.find((item) => item.brand === 'Chromium')?.version).toBe('159.0.8154.112')
  })
})

describe('generateFingerprint', () => {
  it('is stable for a seed and keeps noise off', () => {
    const a = generateFingerprint({ os: 'windows', seed: 'alpha' })
    const b = generateFingerprint({ os: 'windows', seed: 'alpha' })
    expect(a).toEqual(b)
    expect(a.canvasNoise).toBe(false)
    expect(a.audioNoise).toBe(false)
    expect(a.clientRectsNoise).toBe(false)
    expect(a.platform).toBe('Win32')
    expect(a.userAgent).toContain(CHROME_FULL_VERSION)
    expect(a.deviceMemory).toBeLessThanOrEqual(8)
  })

  it('uses MacIntel and an Apple GPU on Apple silicon', () => {
    const fp = generateFingerprint({ os: 'macos-arm', osVersion: '15.7.1', seed: 'mac' })
    expect(fp.platform).toBe('MacIntel')
    expect(fp.clientHints.architecture).toBe('arm')
    expect(fp.clientHints.platform).toBe('macOS')
    expect(fp.webglRenderer).toMatch(/Apple M/)
    expect(fp.userAgent).toContain('Intel Mac OS X 10_15_7')
  })

  it('does not give a Mac fingerprint a Windows GPU', () => {
    const fp = generateFingerprint({ os: 'macos-intel', seed: 'intel' })
    expect(fp.webglRenderer).not.toMatch(/Direct3D/)
  })

  it('caps the memory value Chrome actually exposes', () => {
    expect(chromeDeviceMemory(32)).toBe(8)
    expect(chromeDeviceMemory(4)).toBe(4)
  })
})

describe('engine user agent', () => {
  it('accepts the reduced Chrome 148 string and brand suffixes', () => {
    const fp = generateFingerprint({ os: 'windows', seed: 'ua' })
    const reduced = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36'
    expect(userAgentMatches(reduced, fp)).toBe(true)
    expect(userAgentMatches(reduced.replace('Safari/537.36', 'Safari/537.36 Edg/148.0.0.0'), { ...fp, brand: 'Edge' })).toBe(true)
    expect(userAgentMatches(reduced, { ...fp, brand: 'Opera' })).toBe(true)
    expect(userAgentMatches(reduced, { ...fp, brand: 'Vivaldi' })).toBe(true)
    expect(userAgentMatches('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36', fp)).toBe(false)
  })
})

describe('resolveLaunchFingerprint', () => {
  it('replaces the Chrome version and takes the proxy timezone', () => {
    const fp = generateFingerprint({ os: 'windows', seed: 'tz' })
    const resolved = resolveLaunchFingerprint(fp, {
      proxyTimezone: 'Europe/Berlin',
      proxyCountry: 'DE',
      proxyLatitude: 52.5,
      proxyLongitude: 13.4,
      systemTimezone: 'America/New_York',
      systemLocale: 'en-US',
      chromeVersion: '159.0.8154.200'
    })
    expect(resolved.fingerprint.timezone).toBe('Europe/Berlin')
    expect(resolved.fingerprint.locale).toBe('de-DE')
    expect(resolved.fingerprint.userAgent).toContain('Chrome/159.0.8154.200')
    expect(resolved.fingerprint.latitude).toBe(52.5)
    expect(alignUserAgent(fp.userAgent, '1.2.3.4')).toContain('Chrome/1.2.3.4')
  })

  it('warns when IP mode has no proxy timezone', () => {
    const fp = generateFingerprint({ os: 'windows', seed: 'fallback' })
    const resolved = resolveLaunchFingerprint(fp, {
      systemTimezone: 'UTC',
      systemLocale: 'en-US',
      chromeVersion: CHROME_FULL_VERSION
    })
    expect(resolved.fingerprint.timezone).toBe('UTC')
    expect(resolved.warnings[0]).toMatch(/system timezone/)
    expect(resolved.geoSyncBlocked).toBe(false)
  })

  it('does not copy the computer timezone or language when a proxy lookup is missing', () => {
    const fp = generateFingerprint({ os: 'windows', seed: 'proxied-geo' })
    fp.timezoneMode = 'ip'
    fp.localeMode = 'ip'
    const resolved = resolveLaunchFingerprint(fp, {
      proxied: true,
      systemTimezone: 'America/New_York',
      systemLocale: 'en-US',
      chromeVersion: CHROME_FULL_VERSION
    })
    expect(resolved.geoSyncBlocked).toBe(true)
    expect(resolved.fingerprint.timezone).toBe('')
    expect(resolved.fingerprint.locale).toBe('')
    expect(resolved.fingerprint.timezone).not.toBe('America/New_York')
    expect(resolved.warnings.join(' ')).toMatch(/will not be used/)
  })

  it('falls back unknown countries to en-CC and warns on a cross-OS font list', () => {
    expect(localeForCountry('NZ')).toBe('en-NZ')
    expect(localeForCountry('DE')).toBe('de-DE')
    expect(localeForCountry(null)).toBeNull()
    const fp = generateFingerprint({ os: 'windows', seed: 'fonts' })
    fp.fonts = ['Helvetica Neue', 'Menlo', 'PingFang SC']
    const resolved = resolveLaunchFingerprint(fp, {
      proxyCountry: 'NZ',
      proxied: true,
      systemTimezone: 'UTC',
      systemLocale: 'en-US',
      chromeVersion: CHROME_FULL_VERSION
    })
    expect(resolved.fingerprint.locale).toBe('en-NZ')
    expect(resolved.warnings.join(' ')).toMatch(/font/)
    const intel = generateFingerprint({ os: 'macos-intel', seed: 'intel-map' })
    expect(intel.os).toBe('macos-arm')
    expect(intel.clientHints.architecture).toBe('arm')
  })
})
