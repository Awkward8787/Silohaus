import { readFileSync } from 'node:fs'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { generateFingerprint } from '../../src/shared/fingerprint/generate'
import { pageConfig, renderCheckPage } from '../../src/shared/fingerprint/check-page'

const source = readFileSync(new URL('./engine.js', import.meta.url), 'utf8')

function load() {
  const sandbox: { Silohaus?: EngineApi } = {}
  runInContext(source, createContext(sandbox))
  if (!sandbox.Silohaus) throw new Error('engine did not load')
  return sandbox.Silohaus
}

interface EngineApi {
  applyFingerprint: (scope: Record<string, unknown>, config: ReturnType<typeof pageConfig>) => void
  evaluateAudit: (
    readings: Record<string, unknown>,
    expected: Record<string, unknown>
  ) => { verdict: string; checks: Array<{ id: string; status: string }> }
  rewriteCandidate: (candidate: string, config: { webrtc: string; exitIp: string | null }) => string
}

function scope() {
  class Peer {
    listeners: Record<string, (event: { candidate: { candidate: string } | null }) => void> = {}
    addEventListener(type: string, listener: (event: { candidate: { candidate: string } | null }) => void) {
      this.listeners[type] = listener
    }
    emit(candidate: string) {
      this.listeners.icecandidate?.({ candidate: { candidate } })
    }
  }
  const image = { data: Uint8ClampedArray.from([10, 20, 30, 255]) }
  return {
    Navigator: { prototype: {} as Record<string, unknown> },
    Screen: { prototype: {} as Record<string, unknown> },
    WebGLRenderingContext: { prototype: { getParameter(parameter: number) { return `real-${parameter}` } } },
    WebGL2RenderingContext: { prototype: { getParameter(parameter: number) { return `real-${parameter}` } } },
    CanvasRenderingContext2D: {
      prototype: {
        getImageData() {
          return { data: Uint8ClampedArray.from([10, 20, 30, 255]) }
        }
      }
    },
    document: { fonts: { check: () => true } },
    navigator: { mediaDevices: { enumerateDevices: async () => [] } },
    RTCPeerConnection: Peer,
    image
  }
}

describe('fingerprint engine', () => {
  it('overrides navigator and WebGL, and leaves canvas pixels alone when noise is off', () => {
    const engine = load()
    const fp = generateFingerprint({ os: 'windows', seed: 'engine' })
    const config = pageConfig(fp, { proxy: true, exitIp: '203.0.113.9' })
    const host = scope()
    engine.applyFingerprint(host, config)
    const nav = host.Navigator.prototype as { platform: string; webdriver: boolean; hardwareConcurrency: number }
    expect(nav.platform).toBe('Win32')
    expect(nav.webdriver).toBe(false)
    expect(nav.hardwareConcurrency).toBe(fp.cores)
    expect(host.WebGLRenderingContext.prototype.getParameter(37446)).toBe(fp.webglRenderer)
    const quiet = host.CanvasRenderingContext2D.prototype.getImageData()
    expect(Array.from(quiet.data)).toEqual([10, 20, 30, 255])
    expect(host.document.fonts.check('12px NotARealFont')).toBe(false)
    expect(host.document.fonts.check('12px Arial')).toBe(true)
  })

  it('noises canvas deterministically and strips local ICE addresses', () => {
    const engine = load()
    const fp = generateFingerprint({ os: 'macos-arm', seed: 'noise' })
    fp.canvasNoise = true
    const config = pageConfig(fp, { proxy: true, exitIp: '203.0.113.9' })
    const host = scope()
    engine.applyFingerprint(host, config)
    const first = host.CanvasRenderingContext2D.prototype.getImageData()
    const second = host.CanvasRenderingContext2D.prototype.getImageData()
    expect(first.data[0]).not.toBe(10)
    expect(Array.from(first.data)).toEqual(Array.from(second.data))
    expect(engine.rewriteCandidate('candidate:1 1 UDP 1 192.168.1.20 50000 typ host', config)).toContain('203.0.113.9')
    expect(engine.rewriteCandidate('candidate:1 1 UDP 1 192.168.1.20 50000 typ host', { ...config, exitIp: null, webrtc: 'ip' })).toBe('')
  })

  it('fails a mismatched exit IP and does not call DNS a pass', () => {
    const engine = load()
    const fp = generateFingerprint({ os: 'windows', seed: 'audit' })
    const config = pageConfig({ ...fp, timezone: 'Europe/Berlin' }, { proxy: true, exitIp: '203.0.113.9' })
    const result = engine.evaluateAudit(
      {
        ip: '198.51.100.4',
        timezone: 'Europe/Berlin',
        userAgent: fp.userAgent,
        platform: 'Windows',
        webglRenderer: fp.webglRenderer,
        candidates: ['candidate:1 1 UDP 1 203.0.113.9 9 typ srflx']
      },
      config.expected
    )
    expect(result.verdict).toBe('fail')
    expect(result.checks.find((check) => check.id === 'dns')?.status).toBe('unreachable')
    config.userAgent = '<script>'
    const html = renderCheckPage(config, '/* engine */', '/* check */')
    expect(html).toContain('\\u003cscript>')
    expect(html).toContain('203.0.113.9')
  })
})
