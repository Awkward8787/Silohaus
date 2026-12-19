import http from 'node:http'
import { Server } from 'proxy-chain'
import { fetch, ProxyAgent } from 'undici'
import { upstreamProxyUrl } from '../../shared/proxy/parse'
import type { GeoFetch } from '../../shared/proxy/check'
import type { ParsedProxy } from '../../shared/types'

export async function startForwarder(upstream: string): Promise<{ port: number; close: () => Promise<void> }> {
  const server = new Server({
    host: '127.0.0.1',
    port: 0,
    prepareRequestFunction: () => ({ upstreamProxyUrl: upstream })
  })
  await server.listen()
  return {
    port: server.port,
    close: () => server.close(true)
  }
}

export async function fetchViaForwarder(port: number, url: string, timeoutMs: number): Promise<GeoFetch> {
  const started = Date.now()
  const response = await fetch(url, {
    dispatcher: new ProxyAgent(`http://127.0.0.1:${port}`),
    signal: AbortSignal.timeout(timeoutMs),
    headers: { accept: 'application/json' }
  })
  const body = await response.text()
  return { status: response.status, body, latencyMs: Date.now() - started }
}

export async function fetchThroughProxy(proxy: ParsedProxy, url: string, timeoutMs: number): Promise<GeoFetch> {
  const forwarder = await startForwarder(upstreamProxyUrl(proxy))
  try {
    return await fetchViaForwarder(forwarder.port, url, timeoutMs)
  } catch (error) {
    const probed = await probeUpstream(proxy, Math.min(timeoutMs, 3000))
    if (probed) throw probed
    throw error
  } finally {
    await forwarder.close()
  }
}

export function probeUpstream(proxy: ParsedProxy, timeoutMs: number): Promise<Error | null> {
  return new Promise((resolve) => {
    const socket = http.request({ host: proxy.host, port: proxy.port, method: 'GET', path: '/', timeout: timeoutMs })
    const done = (error: Error | null) => {
      socket.destroy()
      resolve(error)
    }
    socket.once('response', (response) => {
      if (response.statusCode === 407) done(Object.assign(new Error('407'), { status: 407, code: 'AUTH' }))
      else done(null)
    })
    socket.once('timeout', () => done(Object.assign(new Error('timeout'), { code: 'ABORT' })))
    socket.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ECONNREFUSED' || error.code === 'ENOTFOUND' || error.code === 'EAI_AGAIN') {
        done(Object.assign(new Error(error.message), { code: error.code }))
        return
      }
      done(null)
    })
    socket.end()
  })
}
