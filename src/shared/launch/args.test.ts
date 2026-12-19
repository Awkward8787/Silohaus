import { describe, expect, it } from 'vitest'
import { generateFingerprint } from '../fingerprint/generate'
import { argsLeakSecret, buildLaunchArgs, sanitizeSwitches } from './args'

describe('launch args', () => {
  it('points Chrome at the local forwarder and never the proxy password', () => {
    const fingerprint = generateFingerprint({ os: 'windows', seed: 'args' })
    const args = buildLaunchArgs({
      userDataDir: '/tmp/profile',
      fingerprint,
      proxyPort: 43111,
      debugPort: 9333,
      extensionDir: '/tmp/ext',
      extraSwitches: '--disable-gpu --proxy-server=http://user:secret-pass@1.2.3.4:80',
      headless: false,
      sandbox: true,
      startUrl: 'about:blank'
    })
    expect(args).toContain('--proxy-server=http://127.0.0.1:43111')
    expect(args.some((arg) => arg.startsWith('--proxy-server=http://user'))).toBe(false)
    expect(argsLeakSecret(args, 'secret-pass')).toBe(false)
    expect(args).toContain('--disable-gpu')
    expect(args).not.toContain('--enable-automation')
    expect(sanitizeSwitches('--enable-automation --foo').rejected).toContain('--enable-automation')
  })

  it('adds the WebRTC policy only when unproxied UDP is disabled', () => {
    const fingerprint = generateFingerprint({ os: 'macos-arm', seed: 'rtc' })
    fingerprint.webrtc = 'disable-udp'
    const args = buildLaunchArgs({
      userDataDir: '/tmp/profile',
      fingerprint,
      proxyPort: null,
      debugPort: 1,
      extensionDir: '/tmp/ext',
      extraSwitches: '',
      headless: true,
      sandbox: false,
      startUrl: 'about:blank'
    })
    expect(args).toContain('--force-webrtc-ip-handling-policy=disable_non_proxied_udp')
    expect(args).toContain('--headless=new')
    expect(args).toContain('--no-sandbox')
    expect(args.some((arg) => arg.startsWith('--proxy-server='))).toBe(false)
  })
})
