import { EventEmitter } from 'node:events'
import type { ClientRequest } from 'node:http'
import { SocksProxyAgent } from 'socks-proxy-agent'
import { describe, expect, it } from 'vitest'
import { parseProxy, parseProxyList, upstreamProxyUrl } from './parse'

describe('parseProxy', () => {
  it('reads protocol://host:port', () => {
    expect(parseProxy('socks5://10.0.0.8:1080')).toEqual({
      protocol: 'socks5',
      host: '10.0.0.8',
      port: 1080
    })
  })

  it('reads protocol://login:password@host:port and decodes the password', () => {
    expect(parseProxy('http://ada:p%40ss@203.0.113.10:8080')).toEqual({
      protocol: 'http',
      host: '203.0.113.10',
      port: 8080,
      username: 'ada',
      password: 'p@ss'
    })
  })

  it('reads protocol://login:password:host:port', () => {
    expect(parseProxy('https://ada:secret:203.0.113.10:443')).toMatchObject({
      protocol: 'https',
      username: 'ada',
      password: 'secret',
      host: '203.0.113.10',
      port: 443
    })
  })

  it('reads protocol://host:port:login:password', () => {
    expect(parseProxy('socks4://203.0.113.10:1080:ada:secret')).toMatchObject({
      protocol: 'socks4',
      host: '203.0.113.10',
      port: 1080,
      username: 'ada',
      password: 'secret'
    })
  })

  it('reads host:port:user:pass and user:pass@host:port', () => {
    expect(parseProxy('203.0.113.4:8000:ada:secret').protocol).toBe('http')
    expect(parseProxy('ada:secret@203.0.113.4:8000')).toMatchObject({ username: 'ada', port: 8000 })
  })

  it('rejects an unknown scheme and an empty string', () => {
    expect(() => parseProxy('ssh://10.0.0.1:22')).toThrow(/Unsupported protocol/)
    expect(() => parseProxy('   ')).toThrow(/empty/)
  })

  it('keeps credentials out of the Chromium proxy address', () => {
    const upstream = upstreamProxyUrl({
      protocol: 'socks5',
      host: '203.0.113.9',
      port: 1080,
      username: 'ada',
      password: 's ecret'
    })
    expect(upstream).toBe('socks5h://ada:s%20ecret@203.0.113.9:1080')
    expect(upstreamProxyUrl({ protocol: 'socks4', host: '203.0.113.9', port: 1080 })).toBe('socks4a://203.0.113.9:1080')
  })

  it('does not resolve a plain HTTP hostname locally for a SOCKS upstream', async () => {
    const looked: string[] = []
    const lookup = (hostname: string, _options: unknown, callback: (error: Error | null, address: string, family: number) => void) => {
      looked.push(hostname)
      callback(new Error('lookup'), '', 0)
    }
    const host = 'plain-http-dns-leak.invalid'
    const request = () => {
      const req = new EventEmitter() as EventEmitter & { destroy: () => void }
      req.destroy = () => undefined
      return req as unknown as ClientRequest
    }
    const leaky = new SocksProxyAgent('socks5://127.0.0.1:1')
    await leaky.connect(request(), { host, port: 80, lookup } as never).catch(() => undefined)
    expect(looked).toContain(host)
    looked.length = 0
    const safe = new SocksProxyAgent(upstreamProxyUrl({ protocol: 'socks5', host: '127.0.0.1', port: 1 }))
    const safeError = await safe.connect(request(), { host, port: 80, lookup } as never).then(() => null, (error: Error) => error)
    expect(looked).not.toContain(host)
    expect(String(safeError)).not.toMatch(/ENOTFOUND|lookup/)
  })
})

describe('parseProxyList', () => {
  it('imports a mixed list and reports the bad line', () => {
    const result = parseProxyList('socks5://1.1.1.1:1080\n\n# note\nnot a proxy\n10.0.0.2:8080:ada:pw', {
      namePrefix: 'Pool'
    })
    expect(result.proxies.map((item) => item.name)).toEqual(['Pool 1', 'Pool 2'])
    expect(result.errors).toEqual([
      expect.objectContaining({ line: 4, text: 'not a proxy' })
    ])
  })
})
