import type { CookieRecord, Fingerprint } from '../../shared/types'

interface CdpMessage {
  id?: number
  result?: unknown
  error?: { message: string }
}

export class CdpClient {
  private next = 1
  private pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()

  private constructor(private ws: WebSocket) {
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data)) as CdpMessage
      if (!message.id) return
      const pending = this.pending.get(message.id)
      if (!pending) return
      this.pending.delete(message.id)
      if (message.error) pending.reject(new Error(message.error.message))
      else pending.resolve(message.result)
    })
  }

  static async connect(url: string): Promise<CdpClient> {
    const ws = new WebSocket(url)
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener('open', () => resolve())
      ws.addEventListener('error', () => reject(new Error('CDP connection failed')))
    })
    return new CdpClient(ws)
  }

  send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<unknown> {
    const id = this.next++
    const payload: Record<string, unknown> = { id, method, params }
    if (sessionId) payload.sessionId = sessionId
    this.ws.send(JSON.stringify(payload))
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
    })
  }

  close() {
    this.ws.close()
  }
}

export async function preparePage(input: {
  wsEndpoint: string
  fingerprint: Fingerprint
  proxy: boolean
  exitIp: string | null
  cookies: CookieRecord[]
  urls: string[]
}): Promise<void> {
  const client = await CdpClient.connect(input.wsEndpoint)
  try {
    const targets = (await client.send('Target.getTargets')) as { targetInfos: Array<{ targetId: string; type: string }> }
    let targetId = targets.targetInfos.find((target) => target.type === 'page')?.targetId
    if (!targetId) {
      const created = (await client.send('Target.createTarget', { url: 'about:blank' })) as { targetId: string }
      targetId = created.targetId
    }
    const attached = (await client.send('Target.attachToTarget', { targetId, flatten: true })) as { sessionId: string }
    const session = attached.sessionId
    const fp = input.fingerprint
    await client.send('Page.enable', {}, session)
    if (fp.geolocationMode !== 'system' && fp.latitude !== null && fp.longitude !== null) {
      await client.send('Emulation.setGeolocationOverride', { latitude: fp.latitude, longitude: fp.longitude, accuracy: 50 }, session)
    }
    if (input.cookies.length) {
      await client.send('Network.enable', {}, session).catch(() => undefined)
      for (const cookie of input.cookies) {
        await client.send(
          'Network.setCookie',
          {
            name: cookie.name,
            value: cookie.value,
            domain: cookie.domain,
            path: cookie.path,
            secure: cookie.secure,
            httpOnly: cookie.httpOnly,
            sameSite: cookie.sameSite,
            expires: cookie.expires || undefined
          },
          session
        ).catch(() => undefined)
      }
    }
    const [first, ...rest] = input.urls.filter(Boolean)
    if (first) await client.send('Page.navigate', { url: first }, session)
    for (const url of rest) await client.send('Target.createTarget', { url })
  } finally {
    client.close()
  }
}
