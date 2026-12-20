import { describe, expect, it } from 'vitest'
import { classifyProxyError, mapPool, parseGeo, runProxyCheck } from './check'
import type { ParsedProxy } from '../types'

const proxy: ParsedProxy = { protocol: 'http', host: '203.0.113.5', port: 8080, username: 'ada', password: 'pw' }

describe('runProxyCheck', () => {
  it('uses the first endpoint that returns an IP and keeps the geo fields', () => {
    const result = runProxyCheck({
      proxy,
      timeoutMs: 1000,
      now: 50,
      directIp: '198.51.100.9',
      compareDirectIp: true,
      transport: {
        fetchGeo: async (_proxy, url) => {
          if (url.includes('ipinfo')) throw Object.assign(new Error('down'), { code: 'ECONNREFUSED' })
          return {
            status: 200,
            latencyMs: 42,
            body: JSON.stringify({
              query: '203.0.113.50',
              country: 'Germany',
              countryCode: 'DE',
              regionName: 'Berlin',
              city: 'Berlin',
              isp: 'Example ISP',
              as: 'AS64500 Example',
              timezone: 'Europe/Berlin',
              lat: 52.5,
              lon: 13.4
            })
          }
        }
      }
    })
    return expect(result).resolves.toMatchObject({
      ok: true,
      exitIp: '203.0.113.50',
      country: 'DE',
      city: 'Berlin',
      isp: 'Example ISP',
      asn: 'AS64500 Example',
      timezone: 'Europe/Berlin',
      latencyMs: 42,
      matchesDirect: true
    })
  })

  it('fails when the proxied IP is the direct IP', () => {
    return expect(
      runProxyCheck({
        proxy,
        timeoutMs: 1000,
        now: 1,
        compareDirectIp: true,
        directIp: '198.51.100.9',
        endpoints: ['https://ipinfo.io/json'],
        transport: {
          fetchGeo: async () => ({ status: 200, latencyMs: 5, body: '{"ip":"198.51.100.9","country":"US","timezone":"UTC"}' })
        }
      })
    ).resolves.toMatchObject({ ok: false, failureReason: 'direct_match' })
  })

  it('fails closed when a required direct IP lookup does not return', async () => {
    const denied = await runProxyCheck({
      proxy,
      timeoutMs: 1000,
      compareDirectIp: true,
      directIpRequired: true,
      directIp: null,
      endpoints: ['https://ipinfo.io/json'],
      transport: { fetchGeo: async () => ({ status: 200, latencyMs: 1, body: '{"ip":"203.0.113.8","country":"DE"}' }) }
    })
    expect(denied.failureReason).toBe('direct_unknown')
    const allowed = await runProxyCheck({
      proxy,
      timeoutMs: 1000,
      compareDirectIp: true,
      directIpRequired: true,
      directIp: null,
      locksPassed: true,
      acknowledgeUnknownDirect: true,
      endpoints: ['https://ipinfo.io/json'],
      transport: { fetchGeo: async () => ({ status: 200, latencyMs: 1, body: '{"ip":"203.0.113.8","country":"DE"}' }) }
    })
    expect(allowed.ok).toBe(true)
  })

  it('stops on auth failure instead of trying to look healthy', () => {
    return expect(
      runProxyCheck({
        proxy,
        timeoutMs: 1000,
        endpoints: ['https://ipinfo.io/json'],
        transport: { fetchGeo: async () => ({ status: 407, latencyMs: 8, body: '' }) }
      })
    ).resolves.toMatchObject({ ok: false, failureReason: 'auth' })
  })

  it('classifies timeout, DNS, and refusal', () => {
    expect(classifyProxyError(Object.assign(new Error('x'), { code: 'ABORT' })).reason).toBe('timeout')
    expect(classifyProxyError(Object.assign(new Error('x'), { code: 'ENOTFOUND' })).reason).toBe('dns')
    expect(classifyProxyError(Object.assign(new Error('407 nope'), { status: 407 })).reason).toBe('auth')
    const fetched = classifyProxyError(Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED', message: 'connect ECONNREFUSED' } }))
    expect(fetched.reason).toBe('refused')
    expect(fetched.detail).not.toMatch(/fetch failed/)
    const bare = classifyProxyError(new Error('fetch failed'))
    expect(bare.detail).toBe('The proxy did not answer. Check the host, port, and credentials.')
  })

  it('reads ipinfo loc as coordinates', () => {
    expect(parseGeo('{"ip":"1.1.1.1","country":"US","loc":"40.7,-74.0","org":"Cloud","timezone":"America/New_York"}')).toMatchObject({
      latitude: 40.7,
      longitude: -74
    })
  })
})

describe('mapPool', () => {
  it('caps concurrency', async () => {
    let active = 0
    let max = 0
    const results = await mapPool([1, 2, 3, 4, 5], 2, async (item) => {
      active += 1
      max = Math.max(max, active)
      await new Promise((resolve) => setTimeout(resolve, 5))
      active -= 1
      return item * 2
    })
    expect(max).toBeLessThanOrEqual(2)
    expect(results).toEqual([2, 4, 6, 8, 10])
  })
})
