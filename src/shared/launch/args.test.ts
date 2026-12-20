import { describe, expect, it } from 'vitest'
import { generateFingerprint } from '../fingerprint/generate'
import { argsLeakSecret, buildLaunchArgs, checkPageAvoidsLoopback, sanitizeSwitches } from './args'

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
    expect(args).toContain('--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1')
    expect(args).toContain(`--fingerprint=${fingerprint.fingerprintSeed}`)
    expect(args).toContain('--webrtc-ip-handling-policy=disable_non_proxied_udp')
    expect(args.some((arg) => arg.startsWith('--force-webrtc-ip-handling-policy='))).toBe(false)
    expect(args).not.toContain('--disable-non-proxied-udp')
    expect(args).toContain('--disable-quic')
    expect(args).toContain('--dns-over-https-mode=off')
    expect(args).toContain('--disable-features=DnsOverHttps,AsyncDns')
    expect(args).toContain('--proxy-bypass-list=<-loopback>')
    const page = 'chrome-extension://lehefhldlchnnoghpkcpnklgeonoppli/check.html'
    expect(checkPageAvoidsLoopback(args, page)).toBe(true)
    expect(checkPageAvoidsLoopback(args, 'http://127.0.0.1:58888/fingerprint/profile-1')).toBe(false)
    expect(args.some((arg) => arg.startsWith('--user-agent='))).toBe(false)
    expect(args.some((arg) => arg.startsWith('--proxy-server=http://user'))).toBe(false)
    expect(argsLeakSecret(args, 'secret-pass')).toBe(false)
    expect(args).toContain('--disable-gpu')
    expect(args).not.toContain('--enable-automation')
    const blocked = [
      '--proxy-bypass-list=<-loopback>',
      '--no-proxy-server',
      '--proxy-pac-url=http://127.0.0.1/pac',
      '--host-resolver-rules=MAP',
      '--HOST-RULES=MAP',
      '--Proxy-Auto-Detect',
      '--webrtc-ip-handling-policy=default',
      '--disable-non-proxied-udp',
      '--disable-quic',
      '--dns-over-https-mode=secure',
      '--disable-features=DnsOverHttps',
      '--enable-features=AsyncDns',
      '--remote-debugging-address=0.0.0.0',
      '--remote-debugging-pipe',
      '--remote-allow-origins=*',
      '--proxy-resolver-factory=1',
      '--enable-quic'
    ]
    const sanitized = sanitizeSwitches(`--enable-automation --foo ${blocked.join(' ')}`)
    expect(sanitized.rejected).toEqual(expect.arrayContaining(['--enable-automation', ...blocked]))
    expect(sanitized.flags).toEqual(['--foo'])
  })

  it('omits the DNS lock and UDP block when there is no proxy and WebRTC is real', () => {
    const fingerprint = generateFingerprint({ os: 'macos-arm', seed: 'rtc' })
    fingerprint.webrtc = 'real'
    fingerprint.blockUnproxiedUdp = false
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
    expect(args).not.toContain('--disable-non-proxied-udp')
    expect(args).toContain('--webrtc-ip-handling-policy=default')
    expect(args).not.toContain('--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1')
    expect(args).toContain('--headless=new')
    expect(args).toContain('--no-sandbox')
    expect(args.some((arg) => arg.startsWith('--proxy-server='))).toBe(false)
  })
})
