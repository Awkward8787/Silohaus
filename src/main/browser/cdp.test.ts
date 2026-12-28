import { describe, expect, it } from 'vitest'
import { generateFingerprint } from '../../shared/fingerprint/generate'
import { CdpClient, getAllCookies, openPersistentCdp, type CdpSocket } from './cdp'
import { runCookieRobotOnCdp } from './cookie-robot'

class FakeSocket implements CdpSocket {
  sent: string[] = []
  private listeners = new Map<string, Array<(event: { data?: unknown }) => void>>()
  send(data: string) {
    this.sent.push(data)
    const message = JSON.parse(data) as { id: number; method: string; params?: Record<string, unknown> }
    if (message.method === 'Target.setAutoAttach') this.emit({ id: message.id, result: {} })
    if (message.method === 'Emulation.setDeviceMetricsOverride' || message.method === 'Emulation.setGeolocationOverride' || message.method === 'Runtime.runIfWaitingForDebugger') {
      this.emit({ id: message.id, result: {} })
    }
    if (message.method === 'Target.createTarget') this.emit({ id: message.id, result: { targetId: 'tab-1' } })
    if (message.method === 'Target.attachToTarget') this.emit({ id: message.id, result: { sessionId: 'sess-1' } })
    if (message.method === 'Target.closeTarget' || message.method === 'Page.enable') this.emit({ id: message.id, result: {} })
    if (message.method === 'Page.navigate') {
      this.emit({ id: message.id, result: { frameId: 'f1' } })
      setTimeout(() => this.emit({ method: 'Page.loadEventFired', params: {} }), 5)
    }
    if (message.method === 'Storage.getCookies') {
      this.emit({
        id: message.id,
        result: {
          cookies: [
            { name: 'sid', value: 'live123', domain: '.example.com', path: '/', expires: 1900000000, httpOnly: true, secure: true, sameSite: 'Lax' }
          ]
        }
      })
    }
  }
  close() {
    this.emitClose()
  }
  addEventListener(type: 'message' | 'open' | 'error' | 'close', listener: (event: { data?: unknown }) => void) {
    const list = this.listeners.get(type) ?? []
    list.push(listener)
    this.listeners.set(type, list)
  }
  emit(message: unknown) {
    for (const listener of this.listeners.get('message') ?? []) listener({ data: JSON.stringify(message) })
  }
  emitClose() {
    for (const listener of this.listeners.get('close') ?? []) listener({})
  }
}

describe('persistent CDP, live cookie jar, and cookie robot', () => {
  it('auto-attaches and applies geolocation and screen overrides before releasing the target', async () => {
    const socket = new FakeSocket()
    const client = new CdpClient(socket, 500)
    const fingerprint = generateFingerprint({ os: 'windows', seed: 'cdp' })
    fingerprint.geolocationMode = 'manual'
    fingerprint.latitude = 52.5
    fingerprint.longitude = 13.4
    const session = await openPersistentCdp({ client, fingerprint })
    expect(socket.sent.some((line) => line.includes('Target.setAutoAttach') && line.includes('waitForDebuggerOnStart'))).toBe(true)
    socket.emit({
      method: 'Target.attachedToTarget',
      params: { sessionId: 'page-1', waitingForDebugger: true, targetInfo: { type: 'page' } }
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    const methods = socket.sent.map((line) => JSON.parse(line).method as string)
    const metrics = methods.indexOf('Emulation.setDeviceMetricsOverride')
    const geo = methods.indexOf('Emulation.setGeolocationOverride')
    const release = methods.lastIndexOf('Runtime.runIfWaitingForDebugger')
    expect(metrics).toBeGreaterThan(-1)
    expect(geo).toBeGreaterThan(metrics)
    expect(release).toBeGreaterThan(geo)
    session.close()
  })

  it('reads live cookies from CDP and runs cookie robot across URLs', async () => {
    const socket = new FakeSocket()
    const client = new CdpClient(socket, 1000)
    const live = await getAllCookies(client)
    expect(live).toHaveLength(1)
    expect(live[0]).toMatchObject({ domain: '.example.com', name: 'sid', value: 'live123', httpOnly: true, secure: true })

    const robot = await runCookieRobotOnCdp({
      client,
      urls: ['https://example.com', 'ftp://ignored.invalid', 'https://news.ycombinator.com'],
      dwellMs: 0
    })
    expect(robot.result.ok).toBe(true)
    expect(robot.result.visited).toEqual(['https://example.com/', 'https://news.ycombinator.com/'])
    expect(robot.result.cookiesCollected).toBe(1)
    expect(robot.cookies[0].name).toBe('sid')
    client.close()
  })

  it('rejects a pending call when the socket closes', async () => {
    const socket = new FakeSocket()
    const client = new CdpClient(socket, 1000)
    const pending = client.send('Browser.getVersion')
    socket.emitClose()
    await expect(pending).rejects.toThrow(/closed/)
  })
})
