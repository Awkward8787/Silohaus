import { describe, expect, it } from 'vitest'
import { judgeDnsLeak, parseBashWs, parseEdns, readDnsLeak } from './leak'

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
    expect(judgeDnsLeak({ observation: parsed, exitIp: '198.51.100.1', exitCountry: 'US', directIp: '203.0.113.4' }).verdict).toBe('warning')
    expect(
      judgeDnsLeak({
        observation: parsed,
        exitIp: '198.51.100.1',
        exitCountry: 'US',
        exitIsp: 'Amazon.com, Inc.',
        directIp: '203.0.113.4'
      }).verdict
    ).toBe('pass')
    expect(judgeDnsLeak({ observation: parsed, exitIp: '198.51.100.1', exitCountry: 'DE', directIp: '203.0.113.4' }).verdict).toBe('warning')
    expect(
      judgeDnsLeak({
        observation: parsed,
        exitIp: '198.51.100.1',
        exitCountry: 'US',
        exitIsp: 'Comcast',
        directIp: '203.0.113.4'
      }).verdict
    ).toBe('warning')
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
})
