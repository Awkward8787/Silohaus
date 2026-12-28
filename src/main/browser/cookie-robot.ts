import type { CookieRecord } from '../../shared/types'
import { type CdpClient, getAllCookies } from './cdp'

export interface CookieRobotResult {
  ok: boolean
  visited: string[]
  failed: Array<{ url: string; error: string }>
  cookiesCollected: number
}

export function normalizeRobotUrls(urls: string[]): string[] {
  const valid: string[] = []
  const seen = new Set<string>()
  for (const raw of urls) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    try {
      const parsed = new URL(trimmed)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue
      const href = parsed.toString()
      if (!seen.has(href)) {
        seen.add(href)
        valid.push(href)
      }
    } catch {
      /* Ignore invalid URLs. */
    }
  }
  return valid
}

export async function runCookieRobotOnCdp(input: {
  client: CdpClient
  urls: string[]
  dwellMs?: number
  pageTimeoutMs?: number
}): Promise<{ result: CookieRobotResult; cookies: CookieRecord[] }> {
  const urls = normalizeRobotUrls(input.urls)
  if (urls.length === 0) {
    return {
      result: { ok: false, visited: [], failed: [{ url: '', error: 'At least one valid http(s) URL is required' }], cookiesCollected: 0 },
      cookies: []
    }
  }
  const dwellMs = Math.max(0, Math.min(input.dwellMs ?? 1000, 15_000))
  const pageTimeoutMs = Math.max(2000, Math.min(input.pageTimeoutMs ?? 15_000, 60_000))
  const { client } = input

  const created = (await client.send('Target.createTarget', { url: 'about:blank' })) as { targetId: string }
  const targetId = created.targetId
  const attached = (await client.send('Target.attachToTarget', { targetId, flatten: true })) as { sessionId: string }
  const sessionId = attached.sessionId
  await client.send('Page.enable', {}, sessionId)

  const visited: string[] = []
  const failed: Array<{ url: string; error: string }> = []

  try {
    for (const url of urls) {
      try {
        await navigateAndWait(client, sessionId, url, pageTimeoutMs)
        if (dwellMs > 0) await new Promise((resolve) => setTimeout(resolve, dwellMs))
        visited.push(url)
      } catch (error) {
        failed.push({ url, error: error instanceof Error ? error.message : 'Navigation failed' })
      }
    }
    const cookies = await getAllCookies(client)
    return {
      result: {
        ok: visited.length > 0,
        visited,
        failed,
        cookiesCollected: cookies.length
      },
      cookies
    }
  } finally {
    await client.send('Target.closeTarget', { targetId }).catch(() => undefined)
  }
}

async function navigateAndWait(client: CdpClient, sessionId: string, url: string, timeoutMs: number): Promise<void> {
  let resolveLoad: () => void = () => undefined
  const loaded = new Promise<void>((resolve) => {
    resolveLoad = resolve
  })
  const off = client.onEvent((message) => {
    if (message.method === 'Page.loadEventFired' || message.method === 'Page.domContentEventFired') {
      resolveLoad()
    }
  })
  try {
    const nav = (await client.send('Page.navigate', { url }, sessionId, timeoutMs)) as { errorText?: string }
    if (nav?.errorText) throw new Error(nav.errorText)
    await Promise.race([
      loaded,
      new Promise<void>((resolve) => setTimeout(resolve, Math.min(timeoutMs, 8000)))
    ])
  } finally {
    off()
  }
}
