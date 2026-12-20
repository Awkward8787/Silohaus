import { readFileSync } from 'node:fs'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { pageConfig, renderCheckConfigScript, renderCheckPage } from '../../src/shared/fingerprint/check-page'
import { generateFingerprint } from '../../src/shared/fingerprint/generate'

const source = readFileSync(new URL('./engine.js', import.meta.url), 'utf8')
const checkSource = readFileSync(new URL('./check.js', import.meta.url), 'utf8')

function load() {
  const sandbox: { Silohaus?: EngineApi } = {}
  runInContext(source, createContext(sandbox))
  if (!sandbox.Silohaus) throw new Error('engine did not load')
  return sandbox.Silohaus
}

interface EngineApi {
  evaluateAudit: (
    readings: Record<string, unknown>,
    expected: Record<string, unknown>
  ) => { verdict: string; checks: Array<{ id: string; status: string; detail: string }> }
  judgeDnsLeak: (reading: Record<string, unknown> | null, expected: Record<string, unknown>) => { verdict: string }
}

function passingReadings(fp: ReturnType<typeof generateFingerprint>, exitIp: string) {
  return {
    ip: exitIp,
    timezone: 'Europe/Berlin',
    userAgent: fp.userAgent,
    platform: 'Windows',
    webglRenderer: fp.webglRenderer,
    candidates: [] as string[],
    dns: { resolverIp: '203.0.113.50', resolverCountry: 'Germany', resolverAsn: 'AS64500 Example' }
  }
}

describe('check page audit', () => {
  it('fails a public WebRTC address that is not the proxy exit', () => {
    const engine = load()
    const fp = generateFingerprint({ os: 'windows', seed: 'audit' })
    const config = pageConfig({ ...fp, timezone: 'Europe/Berlin' }, { proxy: true, exitIp: '203.0.113.9', directIp: '198.51.100.8' })
    expect(config.expected.directIp).toBe('198.51.100.8')
    const result = engine.evaluateAudit(
      {
        ...passingReadings(fp, '203.0.113.9'),
        candidates: ['candidate:1 1 UDP 2122260223 8.8.8.8 9 typ srflx']
      },
      config.expected
    )
    expect(result.checks.find((check) => check.id === 'webrtc')?.status).toBe('fail')
    const v6 = engine.evaluateAudit(
      {
        ...passingReadings(fp, '203.0.113.9'),
        candidates: ['candidate:1 1 UDP 1 2001:db8:85a3::8a2e:370:7334 9 typ srflx']
      },
      config.expected
    )
    expect(v6.checks.find((check) => check.id === 'webrtc')?.detail).toMatch(/2001:db8/)
    expect(v6.checks.find((check) => check.id === 'webrtc')?.status).toBe('fail')
    expect(result.verdict).toBe('fail')
  })

  it('passes with no candidates only when unproxied UDP is blocked', () => {
    const engine = load()
    const fp = generateFingerprint({ os: 'windows', seed: 'udp' })
    const blocked = pageConfig({ ...fp, timezone: 'Europe/Berlin', webrtc: 'disable-udp' }, { proxy: true, exitIp: '203.0.113.9', directIp: '198.51.100.8' })
    const open = pageConfig({ ...fp, timezone: 'Europe/Berlin', webrtc: 'real', blockUnproxiedUdp: false }, { proxy: false, exitIp: null })
    const blockedResult = engine.evaluateAudit(passingReadings(fp, '203.0.113.9'), blocked.expected)
    expect(blockedResult.checks.find((check) => check.id === 'webrtc')?.status).toBe('pass')
    const openResult = engine.evaluateAudit(
      { ...passingReadings(fp, '203.0.113.9'), ip: null, candidates: [] },
      { ...open.expected, proxy: true, webrtc: 'real', blockUnproxiedUdp: false }
    )
    expect(openResult.checks.find((check) => check.id === 'webrtc')?.status).toBe('fail')
    const extensionLocal = engine.evaluateAudit(
      {
        ...passingReadings(fp, '203.0.113.9'),
        origin: 'chrome-extension://pdomkaekmggflimalhioabnifliapbgd',
        candidates: ['candidate:1 1 UDP 1 172.30.0.4 50000 typ host']
      },
      blocked.expected
    )
    expect(extensionLocal.checks.find((check) => check.id === 'webrtc')?.status).toBe('pass')
    expect(extensionLocal.checks.find((check) => check.id === 'webrtc')?.detail).toMatch(/Extension-origin local candidates are ignored/)
    const extensionPublic = engine.evaluateAudit(
      {
        ...passingReadings(fp, '203.0.113.9'),
        origin: 'chrome-extension://pdomkaekmggflimalhioabnifliapbgd',
        candidates: ['candidate:1 1 UDP 1 8.8.8.8 9 typ srflx']
      },
      blocked.expected
    )
    expect(extensionPublic.checks.find((check) => check.id === 'webrtc')?.status).toBe('fail')
  })

  it('turns a same-country DNS provider mismatch into a warning verdict', () => {
    const engine = load()
    const fp = generateFingerprint({ os: 'windows', seed: 'dns-warn' })
    const config = pageConfig({ ...fp, timezone: 'Europe/Berlin' }, {
      proxy: true,
      exitIp: '203.0.113.9',
      exitCountry: 'DE',
      exitIsp: 'Example Proxy',
      directIp: '198.51.100.8'
    })
    const result = engine.evaluateAudit(
      {
        ...passingReadings(fp, '203.0.113.9'),
        dns: { resolverIp: '203.0.113.50', resolverCountry: 'Germany', resolverAsn: 'AS15169 Google' }
      },
      config.expected
    )
    expect(result.checks.find((check) => check.id === 'dns')?.status).toBe('info')
    expect(result.checks.find((check) => check.id === 'webgl')?.detail).toMatch(/Engine reported:/)
    expect(result.verdict).toBe('pass')
    expect(engine.judgeDnsLeak(null, config.expected).verdict).toBe('unreachable')
    expect(checkSource).toContain('https://bash.ws/dnsleak/test/')
    expect(checkSource).toContain('https://edns.ip-api.com/json')
    expect(source).not.toContain('applyFingerprint')
    const html = renderCheckPage({ ...config, engineLabel: 'Chromium 148.0.7778.215' })
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    expect(scripts.length).toBeGreaterThan(0)
    for (const script of scripts) {
      expect(script[1]).toMatch(/\bsrc=/)
      expect(script[2].trim()).toBe('')
    }
    expect(html).toContain('src="config.js"')
    expect(html).toContain('src="engine.js"')
    expect(html).toContain('src="check.js"')
    expect(html).toContain('Chromium 148.0.7778.215')
    expect(renderCheckConfigScript({ ...config, engineLabel: 'Chromium 148.0.7778.215' })).toContain('Chromium 148.0.7778.215')
  })
})
