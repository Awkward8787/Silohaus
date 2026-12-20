import type { CookieRecord, Fingerprint } from '../../shared/types'

interface CdpMessage {
  id?: number
  method?: string
  params?: Record<string, unknown>
  result?: unknown
  error?: { message: string }
}

export interface CdpSocket {
  send(data: string): void
  close(): void
  addEventListener(type: 'message' | 'open' | 'error' | 'close', listener: (event: { data?: unknown }) => void): void
}

export class CdpClient {
  private next = 1
  private pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>()
  private listeners = new Set<(message: CdpMessage) => void>()
  private closed = false

  constructor(
    private ws: CdpSocket,
    private timeoutMs = 8000
  ) {
    ws.addEventListener('message', (event) => {
      let message: CdpMessage
      try {
        message = JSON.parse(String(event.data)) as CdpMessage
      } catch {
        return
      }
      if (message.id) {
        const pending = this.pending.get(message.id)
        if (!pending) return
        clearTimeout(pending.timer)
        this.pending.delete(message.id)
        if (message.error) pending.reject(new Error(message.error.message))
        else pending.resolve(message.result)
        return
      }
      for (const listener of this.listeners) listener(message)
    })
    const fail = () => this.failPending(new Error('CDP socket closed'))
    ws.addEventListener('close', fail)
    ws.addEventListener('error', fail)
  }

  static async connect(url: string, timeoutMs = 8000): Promise<CdpClient> {
    const ws = new WebSocket(url)
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP connection timed out')), timeoutMs)
      ws.addEventListener('open', () => {
        clearTimeout(timer)
        resolve()
      })
      ws.addEventListener('error', () => {
        clearTimeout(timer)
        reject(new Error('CDP connection failed'))
      })
    })
    return new CdpClient(ws as unknown as CdpSocket, timeoutMs)
  }

  onEvent(listener: (message: CdpMessage) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  send(method: string, params: Record<string, unknown> = {}, sessionId?: string, timeoutMs = this.timeoutMs): Promise<unknown> {
    if (this.closed) return Promise.reject(new Error('CDP socket closed'))
    const id = this.next++
    const payload: Record<string, unknown> = { id, method, params }
    if (sessionId) payload.sessionId = sessionId
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`CDP ${method} timed out`))
      }, timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      this.ws.send(JSON.stringify(payload))
    })
  }

  close() {
    this.failPending(new Error('CDP socket closed'))
    try {
      this.ws.close()
    } catch {
      /* The socket may already be gone. */
    }
  }

  private failPending(error: Error) {
    if (this.closed) return
    this.closed = true
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(error)
    }
    this.pending.clear()
  }
}

export interface PersistentCdp {
  client: CdpClient
  close: () => void
}

const ATTACHED = new Set(['page', 'iframe', 'popup'])

export async function openPersistentCdp(input: { client: CdpClient; fingerprint: Fingerprint }): Promise<PersistentCdp> {
  const { client, fingerprint } = input
  client.onEvent((message) => {
    if (message.method !== 'Target.attachedToTarget') return
    const params = message.params ?? {}
    const sessionId = typeof params.sessionId === 'string' ? params.sessionId : ''
    const targetInfo = params.targetInfo as { type?: string } | undefined
    const type = targetInfo?.type ?? ''
    if (!sessionId || !ATTACHED.has(type)) return
    void applyTargetOverrides(client, sessionId, fingerprint)
  })
  await client.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true })
  return {
    client,
    close: () => client.close()
  }
}

export async function applyTargetOverrides(client: CdpClient, sessionId: string, fingerprint: Fingerprint): Promise<void> {
  await client.send(
    'Emulation.setDeviceMetricsOverride',
    {
      width: fingerprint.screen.width,
      height: fingerprint.screen.height,
      deviceScaleFactor: fingerprint.screen.scale,
      mobile: false
    },
    sessionId
  )
  if (fingerprint.geolocationMode !== 'system' && fingerprint.latitude !== null && fingerprint.longitude !== null) {
    await client.send(
      'Emulation.setGeolocationOverride',
      { latitude: fingerprint.latitude, longitude: fingerprint.longitude, accuracy: 50 },
      sessionId
    )
  }
  await client.send('Runtime.runIfWaitingForDebugger', {}, sessionId).catch(() => undefined)
}

export async function preparePage(input: {
  client?: CdpClient
  wsEndpoint?: string
  fingerprint: Fingerprint
  proxy: boolean
  exitIp: string | null
  cookies: CookieRecord[]
  urls: string[]
}): Promise<PersistentCdp> {
  const client = input.client ?? (await CdpClient.connect(input.wsEndpoint || ''))
  const session = await openPersistentCdp({ client, fingerprint: input.fingerprint })
  try {
    const targets = (await client.send('Target.getTargets')) as { targetInfos?: Array<{ targetId: string; type: string }> }
    let targetId = targets.targetInfos?.find((target) => target.type === 'page')?.targetId
    if (!targetId) {
      const created = (await client.send('Target.createTarget', { url: 'about:blank' })) as { targetId: string }
      targetId = created.targetId
    }
    const attached = (await client.send('Target.attachToTarget', { targetId, flatten: true })) as { sessionId: string }
    const page = attached.sessionId
    await client.send('Page.enable', {}, page)
    await applyTargetOverrides(client, page, input.fingerprint)
    if (input.cookies.length) {
      await client.send('Network.enable', {}, page).catch(() => undefined)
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
          page
        ).catch(() => undefined)
      }
    }
    const [first, ...rest] = input.urls.filter(Boolean)
    if (first) await client.send('Page.navigate', { url: first }, page)
    for (const url of rest) await client.send('Target.createTarget', { url })
  } catch (error) {
    session.close()
    throw error
  }
  return session
}
