import { describe, expect, it } from 'vitest'
import { isPublicResolver, judgeDnsLeak, parseBashWs, parseDirectBaseline, parseEdns, readDirectBaseline, readDnsLeak } from './leak'

const edns = JSON.stringify({ dns: { geo: 'United States - Amazon.com, Inc.', ip: '3.239.157.31' } })
const bash = JSON.stringify([
  { ip: '203.0.113.8', country: 'de', country_name: 'Germany', asn: 'AS64500 Example', type: 'ip' },
  { ip: '203.0.113.9', country: 'de', country_name: 'Germany', asn: 'AS64500 Example', type: 'dns' }
])

describe('DNS leak verdict', () => {
  it('parses edns and bash.ws payloads', () => {
    expect(parseEdns(edns)).toMatchObject({ resolverIp: '3.239.157.31', resolverCountry: 'United States' })
    expect(parseBashWs(bash)?.resolverIp).toBe('203.0.113.9')
    expect(parseEdns('not-json')).toBeNull()
  })

  it('leaks when the resolver is the direct IP, and passes when it matches the exit country', () => {
    const parsed = parseEdns(edns)!
    expect(judgeDnsLeak({ observation: parsed, exitIp: '198.51.100.1', exitCountry: 'DE', directIp: '3.239.157.31' }).verdict).toBe('leak')
    expect(judgeDnsLeak({ observation: parsed, exitIp: '198.51.100.1', exitCountry: 'US', directIp: '203.0.113.4' }).verdict).toBe('info')
    expect(
      judgeDnsLeak({
        observation: parsed,
        exitIp: '198.51.100.1',
        exitCountry: 'US',
        exitIsp: 'Amazon.com, Inc.',
        directIp: '203.0.113.4'
      }).verdict
    ).toBe('pass')
    expect(judgeDnsLeak({ observation: parsed, exitIp: '198.51.100.1', exitCountry: 'DE', directIp: '203.0.113.4' }).verdict).toBe('warn')
    expect(
      judgeDnsLeak({
        observation: parsed,
        exitIp: '198.51.100.1',
        exitCountry: 'US',
        exitIsp: 'Comcast',
        directIp: '203.0.113.4'
      }).verdict
    ).toBe('info')
  })

  it('allows Google Public DNS on an AT&T US exit and flags a second bash.ws row that matches the computer', () => {
    const google = parseEdns(JSON.stringify({ dns: { ip: '172.253.93.220', geo: 'United States - Google LLC', asn: 'AS15169 Google LLC' } }))!
    const att = judgeDnsLeak({
      observation: google,
      exitIp: '12.200.10.20',
      exitCountry: 'US',
      exitAsn: 'AS7018',
      exitIsp: 'AT&T Enterprise LLC',
      directIp: '203.0.113.10',
      directResolverIp: '203.0.113.11',
      directResolverAsn: 'AS701'
    })
    expect(att.verdict).toBe('info')
    expect(isPublicResolver('172.253.93.220', null)).toBe(true)
    const cloudflare = judgeDnsLeak({
      observation: {
        resolverIp: '1.1.1.1',
        resolverCountry: 'Australia',
        resolverAsn: 'AS13335 Cloudflare',
        endpoint: 'https://edns.ip-api.com/json',
        error: null,
        resolvers: [{ ip: '1.1.1.1', country: 'Australia', asn: 'AS13335 Cloudflare' }]
      },
      exitIp: '203.0.113.50',
      exitCountry: 'DE',
      exitAsn: 'AS64500',
      exitIsp: 'Example ISP',
      directIp: '198.51.100.9',
      directResolverIp: '198.51.100.10'
    })
    expect(cloudflare.verdict).toBe('info')
    const bashRows = parseBashWs(
      JSON.stringify([
        { type: 'ip', ip: '203.0.113.50', country_name: 'Germany', asn: 'AS64500' },
        { type: 'dns', ip: '203.0.113.50', country_name: 'Germany', asn: 'AS64500 Example' },
        { type: 'dns', ip: '198.51.100.10', country_name: 'United States', asn: 'AS701 Verizon' }
      ])
    )
    expect(bashRows?.resolvers).toHaveLength(2)
    const leaked = judgeDnsLeak({
      observation: bashRows,
      exitIp: '203.0.113.50',
      exitCountry: 'DE',
      exitAsn: 'AS64500',
      exitIsp: 'Example',
      directIp: '198.51.100.9',
      directResolverIp: '198.51.100.10',
      directResolverAsn: 'AS701'
    })
    expect(leaked.verdict).toBe('leak')
    expect(leaked.resolverIp).toBe('198.51.100.10')
  })

  it('does not call an unreachable endpoint a pass', async () => {
    const result = await readDnsLeak({
      exitIp: '198.51.100.1',
      exitCountry: 'US',
      directIp: '203.0.113.4',
      id: 'test-id',
      fetchText: async () => {
        throw new Error('timeout')
      }
    })
    expect(result.verdict).toBe('unreachable')
    expect(result.detail).toMatch(/timeout/)
    expect(result.verdict).not.toBe('pass')
  })

  it('uses bash.ws when edns has no resolver', async () => {
    const result = await readDnsLeak({
      exitIp: '203.0.113.8',
      exitCountry: 'DE',
      exitIsp: 'Example',
      directIp: '198.51.100.9',
      id: '99',
      fetchText: async (url) => {
        if (url.includes('edns.ip-api.com')) return { status: 200, body: '{}' }
        if (url.includes('bash.ws/dnsleak')) return { status: 200, body: bash }
        return { status: 404, body: '' }
      }
    })
    expect(result.verdict).toBe('pass')
    expect(result.resolverIp).toBe('203.0.113.9')
  })

  it('caches the off-proxy edns baseline for five minutes', async () => {
    let calls = 0
    const body = JSON.stringify({ ip: '198.51.100.8', country: 'United States', as: 'AS7922 Comcast', dns: { ip: '8.8.8.8', geo: 'United States - Google LLC', asn: 'AS15169' } })
    const first = await readDirectBaseline({
      now: 1_000,
      fetchText: async () => {
        calls += 1
        return { status: 200, body }
      }
    })
    expect(parseDirectBaseline(body)).toMatchObject({ directIp: '198.51.100.8', directResolverIp: '8.8.8.8', directResolverAsn: 'AS15169' })
    const second = await readDirectBaseline({ now: 1_000 + 60_000, cache: first.cache, fetchText: async () => { calls += 1; return { status: 500, body: '' } } })
    expect(second.baseline.directResolverIp).toBe('8.8.8.8')
    expect(calls).toBe(1)
  })
})
