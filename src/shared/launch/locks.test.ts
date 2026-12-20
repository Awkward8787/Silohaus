import { describe, expect, it } from 'vitest'
import { generateFingerprint } from '../fingerprint/generate'
import { buildLaunchArgs } from './args'
import { verifyLaunchLocks } from './locks'

describe('verifyLaunchLocks', () => {
  it('accepts a proxied launch whose switches, preferences, and SOCKS scheme match', () => {
    const fingerprint = generateFingerprint({ os: 'windows', seed: 'locks' })
    const args = buildLaunchArgs({
      userDataDir: '/tmp/profile',
      fingerprint,
      proxyPort: 43111,
      debugPort: 9333,
      extensionDir: '/tmp/ext',
      extraSwitches: '',
      headless: false,
      sandbox: true,
      startUrl: 'about:blank'
    })
    const tokenArgs = args.map((arg) => (arg.startsWith('--proxy-server=') ? '--proxy-server=http://silohaus:token@127.0.0.1:43111' : arg))
    const ok = verifyLaunchLocks({
      args: tokenArgs,
      proxyPort: 43111,
      token: 'token',
      upstreamUrl: 'socks5h://user:pass@10.0.0.1:1080',
      chromiumVerified: true,
      preferences: {
        dns_over_https: { mode: 'off' },
        webrtc: { ip_handling_policy: 'disable_non_proxied_udp' },
        async_dns: { enabled: false }
      }
    })
    expect(ok.ok).toBe(true)
    const broken = verifyLaunchLocks({
      args: args.filter((arg) => !arg.startsWith('--disable-quic')),
      proxyPort: 43111,
      upstreamUrl: 'socks5://user:pass@10.0.0.1:1080',
      chromiumVerified: false,
      preferences: {}
    })
    expect(broken.ok).toBe(false)
    expect(broken.failures.join(' ')).toMatch(/disable-quic/)
    expect(broken.failures.join(' ')).toMatch(/socks5h/)
    expect(broken.failures.join(' ')).toMatch(/hash/)
  })
})
