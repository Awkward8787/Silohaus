import { describe, expect, it } from 'vitest'
import { generateFingerprint } from './generate'
import {
  ENGINE_CAPABILITIES,
  blocksUnproxiedUdp,
  disableSpoofingList,
  engineSeed,
  fingerprintFlags,
  fingerprintSeedFrom,
  newFingerprintSeed,
  platformVersionForEngine
} from './engine'

describe('fingerprint-chromium flags', () => {
  it('stores a stable non-zero 32-bit seed and can mint a new one', () => {
    const seed = fingerprintSeedFrom('profile-alpha')
    expect(seed).toBe(fingerprintSeedFrom('profile-alpha'))
    expect(seed).toBeGreaterThan(0)
    expect(seed).toBeLessThanOrEqual(0xffff_ffff)
    const fresh = newFingerprintSeed()
    expect(fresh).toBeGreaterThan(0)
    expect(fresh).toBeLessThanOrEqual(0xffff_ffff)
  })

  it('passes normalized Windows Client Hints platformVersion and locks DNS and unproxied UDP', () => {
    const fp = generateFingerprint({ os: 'windows', osVersion: '10.0.22631', seed: 'engine-flags' })
    expect(platformVersionForEngine(fp)).toBe('15.0.0')
    const flags = fingerprintFlags(fp, { timezone: 'Europe/Berlin', locale: 'de-DE', languages: ['de-DE', 'de'] })
    expect(flags).toContain(`--fingerprint=${fp.fingerprintSeed}`)
    expect(flags).toContain('--fingerprint-platform=windows')
    expect(flags).toContain('--fingerprint-platform-version=15.0.0')
    expect(flags).not.toContain('--fingerprint-platform-version=10.0.22631')
    expect(flags).toContain('--fingerprint-brand=Chrome')
    expect(flags).toContain('--fingerprint-brand-version=148.0.7778.215')
    expect(flags).toContain(`--fingerprint-hardware-concurrency=${fp.cores}`)
    expect(flags).toContain(`--force-device-scale-factor=${fp.screen.scale}`)
    expect(flags).toContain('--timezone=Europe/Berlin')
    expect(flags).toContain('--lang=de-DE')
    expect(flags).toContain('--accept-lang=de-DE,de')
    expect(flags).toContain('--webrtc-ip-handling-policy=disable_non_proxied_udp')
    expect(flags).not.toContain('--disable-non-proxied-udp')
    expect(flags.some((flag) => flag.startsWith('--disable-spoofing='))).toBe(false)
    fp.blockUnproxiedUdp = false
    fp.webrtc = 'real'
    const locked = fingerprintFlags(fp, { timezone: 'UTC', locale: 'en-US', languages: ['en-US'] }, { proxied: true })
    expect(locked).toContain('--webrtc-ip-handling-policy=disable_non_proxied_udp')
  })

  it('supports Opera and Vivaldi brands and exposes engine capabilities', () => {
    const fp = generateFingerprint({ os: 'windows', osVersion: '10.0.19045', seed: 'brands' })
    fp.brand = 'Opera'
    const operaFlags = fingerprintFlags(fp, { timezone: 'UTC', locale: 'en-US', languages: ['en-US'] })
    expect(operaFlags).toContain('--fingerprint-brand=Opera')
    expect(operaFlags).toContain('--fingerprint-platform-version=10.0.0')
    fp.brand = 'Vivaldi'
    const vivaldiFlags = fingerprintFlags(fp, { timezone: 'UTC', locale: 'en-US', languages: ['en-US'] })
    expect(vivaldiFlags).toContain('--fingerprint-brand=Vivaldi')
    expect(ENGINE_CAPABILITIES.nativeSwitches).toContain('platformVersion')
    expect(ENGINE_CAPABILITIES.unsupportedByEngine.length).toBeGreaterThan(0)
  })

  it('maps real surfaces to --disable-spoofing and leaves UDP open when protection is off', () => {
    const fp = generateFingerprint({ os: 'macos-arm', seed: 'real-surfaces' })
    fp.spoofCanvas = false
    fp.spoofGpu = false
    fp.spoofAudio = false
    fp.blockUnproxiedUdp = false
    fp.webrtc = 'real'
    expect(disableSpoofingList(fp)).toEqual(['canvas', 'audio', 'gpu'])
    const flags = fingerprintFlags(fp, { timezone: 'UTC', locale: 'en-US', languages: ['en-US', 'en'] })
    expect(flags).toContain('--fingerprint-platform=macos')
    expect(flags).toContain('--disable-spoofing=canvas,audio,gpu')
    expect(flags).not.toContain('--disable-non-proxied-udp')
    expect(blocksUnproxiedUdp(fp)).toBe(false)
    expect(engineSeed({ fingerprintSeed: 0, seed: 'fallback' })).toBe(fingerprintSeedFrom('fallback'))
  })

  it('keeps generated and migrated seeds divisible by 3 so deviceMemory stays 8', () => {
    for (let index = 0; index < 200; index += 1) {
      const os = index % 2 === 0 ? 'windows' : 'macos-arm'
      const fp = generateFingerprint({ os, seed: `profile-${index}` })
      expect(engineSeed(fp) % 3).toBe(0)
      expect(fp.fingerprintSeed % 3).toBe(0)
    }
    expect(engineSeed({ fingerprintSeed: 10, seed: 'migrated' }) % 3).toBe(0)
    expect(engineSeed({ fingerprintSeed: 16, seed: 'migrated' }) % 3).toBe(0)
    expect(engineSeed({ fingerprintSeed: 32, seed: 'migrated' }) % 3).toBe(0)
  })
})
