import { describe, expect, it } from 'vitest'
import { generateFingerprint } from '../../shared/fingerprint/generate'
import { CdpClient, openPersistentCdp, type CdpSocket } from './cdp'

class FakeSocket implements CdpSocket {
  sent: string[] = []
  private listeners = new Map<string, Array<(event: { data?: unknown }) => void>>()
  send(data: string) {
    this.sent.push(data)
    const message = JSON.parse(data) as { id: number; method: string }
    if (message.method === 'Target.setAutoAttach') this.emit({ id: message.id, result: {} })
    if (message.method === 'Emulation.setDeviceMetricsOverride' || message.method === 'Emulation.setGeolocationOverride' || message.method === 'Runtime.runIfWaitingForDebugger') {
      this.emit({ id: message.id, result: {} })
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

describe('persistent CDP', () => {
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

  it('rejects a pending call when the socket closes', async () => {
    const socket = new FakeSocket()
    const client = new CdpClient(socket, 1000)
    const pending = client.send('Browser.getVersion')
    socket.emitClose()
    await expect(pending).rejects.toThrow(/closed/)
  })
})
