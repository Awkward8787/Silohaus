import type { DnsLeakResult } from '../types'

export interface DnsObservation {
  resolverIp: string | null
  resolverCountry: string | null
  resolverAsn: string | null
  endpoint: string | null
  error: string | null
}

export function parseEdns(body: string): DnsObservation | null {
  let data: unknown
  try {
    data = JSON.parse(body)
  } catch {
    return null
  }
  if (!data || typeof data !== 'object') return null
  const dns = (data as { dns?: { ip?: unknown; geo?: unknown } }).dns
  const ip = typeof dns?.ip === 'string' ? dns.ip : ''
  if (!ip) return null
  const geo = typeof dns?.geo === 'string' ? dns.geo : ''
  const country = geo.split(' - ')[0]?.trim() || null
  return { resolverIp: ip, resolverCountry: country, resolverAsn: geo || null, endpoint: 'https://edns.ip-api.com/json', error: null }
}

export function parseBashWs(body: string): DnsObservation | null {
  let data: unknown
  try {
    data = JSON.parse(body)
  } catch {
    return null
  }
  if (!Array.isArray(data)) return null
  const resolvers = data.filter((row) => row && typeof row === 'object' && (row as { type?: string }).type === 'dns') as Array<{
    ip?: string
    country?: string
    country_name?: string
    asn?: string
  }>
  const first = resolvers.find((row) => row.ip)
  if (!first?.ip) return null
  return {
    resolverIp: first.ip,
    resolverCountry: first.country_name || first.country || null,
    resolverAsn: first.asn || null,
    endpoint: 'https://bash.ws/dnsleak',
    error: null
  }
}

export function providerMatch(resolverAsn: string | null, exitAsn: string | null, exitIsp: string | null): 'match' | 'mismatch' | 'unknown' {
  const left = (resolverAsn || '').toLowerCase()
  const right = [exitAsn, exitIsp].filter(Boolean).join(' ').toLowerCase()
  if (!left || !right) return 'unknown'
  const leftAs: string[] = left.match(/\bas\d+\b/g) ?? []
  const rightAs: string[] = right.match(/\bas\d+\b/g) ?? []
  if (leftAs.length && rightAs.length) return leftAs.some((item) => rightAs.includes(item)) ? 'match' : 'mismatch'
  const isp = (exitIsp || '').toLowerCase()
  if (isp && left.includes(isp)) return 'match'
  const asn = (exitAsn || '').toLowerCase()
  if (asn && left.includes(asn)) return 'match'
  return 'mismatch'
}

export function judgeDnsLeak(input: {
  observation: DnsObservation | null
  exitIp: string | null
  exitCountry: string | null
  exitAsn?: string | null
  exitIsp?: string | null
  directIp: string | null
  error?: string | null
}): DnsLeakResult {
  const observation = input.observation
  if (!observation?.resolverIp) {
    return {
      verdict: 'unreachable',
      resolverIp: null,
      resolverCountry: null,
      resolverAsn: null,
      endpoint: observation?.endpoint ?? null,
      error: input.error || observation?.error || 'The DNS leak endpoint did not return a resolver.',
      detail: input.error || observation?.error || 'The DNS leak endpoint did not return a resolver. This is not a pass.'
    }
  }
  const base = { ...observation, error: null }
  if (input.directIp && observation.resolverIp === input.directIp) {
    return {
      ...base,
      verdict: 'leak',
      detail: `Resolver ${observation.resolverIp} is this computer’s direct IP. DNS is not staying inside the proxy.`
    }
  }
  if (input.exitIp && observation.resolverIp === input.exitIp) {
    return { ...base, verdict: 'pass', detail: `Resolver ${observation.resolverIp} matches the proxy exit.` }
  }
  const resolverCountry = normalizeCountry(observation.resolverCountry)
  const exitCountry = normalizeCountry(input.exitCountry)
  if (resolverCountry && exitCountry && resolverCountry === exitCountry) {
    const provider = providerMatch(observation.resolverAsn, input.exitAsn ?? null, input.exitIsp ?? null)
    if (provider !== 'match') {
      const why = provider === 'unknown' ? 'its provider could not be confirmed' : `its provider does not match the proxy (${input.exitIsp || input.exitAsn})`
      return {
        ...base,
        verdict: 'warning',
        detail: `Resolver ${observation.resolverIp} is in ${observation.resolverCountry}, but ${why}. Same country is not a pass.`
      }
    }
    return {
      ...base,
      verdict: 'pass',
      detail: `Resolver ${observation.resolverIp} (${observation.resolverCountry}) matches the proxy country and provider.`
    }
  }
  if (resolverCountry && exitCountry) {
    return {
      ...base,
      verdict: 'warning',
      detail: `Resolver ${observation.resolverIp} is in ${observation.resolverCountry}, while the proxy exit is ${input.exitCountry}. This can be the provider’s DNS, or a leak.`
    }
  }
  return {
    ...base,
    verdict: 'warning',
    detail: `Resolver ${observation.resolverIp}${observation.resolverAsn ? ` (${observation.resolverAsn})` : ''}. It is not the exit IP${input.directIp ? ' and it is not this computer’s direct IP' : ''}.`
  }
}

const COUNTRIES: Record<string, string> = {
  us: 'us',
  usa: 'us',
  'united states': 'us',
  de: 'de',
  germany: 'de',
  deutschland: 'de',
  gb: 'gb',
  uk: 'gb',
  'united kingdom': 'gb',
  fr: 'fr',
  france: 'fr',
  nl: 'nl',
  netherlands: 'nl',
  jp: 'jp',
  japan: 'jp',
  ca: 'ca',
  canada: 'ca',
  au: 'au',
  australia: 'au',
  br: 'br',
  brazil: 'br',
  in: 'in',
  india: 'in',
  sg: 'sg',
  singapore: 'sg',
  cn: 'cn',
  china: 'cn'
}

function normalizeCountry(value: string | null | undefined): string {
  if (!value) return ''
  const text = value.trim().toLowerCase()
  if (COUNTRIES[text]) return COUNTRIES[text]
  const first = text.split(/[\s,/-]/)[0] ?? ''
  return COUNTRIES[first] ?? first
}

export async function readDnsLeak(input: {
  fetchText: (url: string) => Promise<{ status: number; body: string }>
  exitIp: string | null
  exitCountry: string | null
  exitAsn?: string | null
  exitIsp?: string | null
  directIp: string | null
  id?: string
}): Promise<DnsLeakResult> {
  const errors: string[] = []
  try {
    const edns = await input.fetchText('https://edns.ip-api.com/json')
    if (edns.status >= 200 && edns.status < 300) {
      const parsed = parseEdns(edns.body)
      if (parsed) return judgeDnsLeak({ observation: parsed, exitIp: input.exitIp, exitCountry: input.exitCountry, exitAsn: input.exitAsn, exitIsp: input.exitIsp, directIp: input.directIp })
      errors.push('edns.ip-api.com returned no resolver IP')
    } else {
      errors.push(`edns.ip-api.com returned HTTP ${edns.status}`)
    }
  } catch (error) {
    errors.push(error instanceof Error ? error.message : 'edns.ip-api.com could not be reached')
  }
  const id = input.id || `${Date.now()}`
  try {
    for (let probe = 1; probe <= 3; probe += 1) {
      try {
        await input.fetchText(`https://${probe}.${id}.bash.ws`)
      } catch {
        // The hostname lookup is the measurement. A failed HTTP response still counts.
      }
    }
    const bash = await input.fetchText(`https://bash.ws/dnsleak/test/${id}?json`)
    if (bash.status >= 200 && bash.status < 300) {
      const parsed = parseBashWs(bash.body)
      if (parsed) return judgeDnsLeak({ observation: parsed, exitIp: input.exitIp, exitCountry: input.exitCountry, exitAsn: input.exitAsn, exitIsp: input.exitIsp, directIp: input.directIp })
      errors.push('bash.ws returned no DNS resolver')
    } else {
      errors.push(`bash.ws returned HTTP ${bash.status}`)
    }
  } catch (error) {
    errors.push(error instanceof Error ? error.message : 'bash.ws could not be reached')
  }
  return judgeDnsLeak({ observation: null, exitIp: input.exitIp, exitCountry: input.exitCountry, exitAsn: input.exitAsn, exitIsp: input.exitIsp, directIp: input.directIp, error: errors.join(' ') })
}
