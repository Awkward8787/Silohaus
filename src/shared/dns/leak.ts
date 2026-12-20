import type { DnsLeakResult, DnsVerdict } from '../types'

export interface DnsResolverRow {
  ip: string
  country: string | null
  asn: string | null
}

export interface DnsObservation {
  resolverIp: string | null
  resolverCountry: string | null
  resolverAsn: string | null
  endpoint: string | null
  error: string | null
  resolvers: DnsResolverRow[]
}

export interface DirectBaseline {
  directIp: string | null
  directResolverIp: string | null
  directResolverAsn: string | null
  directResolverCountry: string | null
  at: number
}

export const BASELINE_TTL_MS = 5 * 60 * 1000

interface PublicResolver {
  name: string
  asns: string[]
  ranges: string[]
  names: string[]
}

/** Public resolvers are identified by ASN and by the ranges those networks announce. */
export const PUBLIC_RESOLVERS: PublicResolver[] = [
  { name: 'Google', asns: ['AS15169'], ranges: ['8.8.8.0/24', '8.8.4.0/24', '172.253.0.0/16', '172.217.0.0/16', '216.239.32.0/19'], names: ['google'] },
  { name: 'Cloudflare', asns: ['AS13335'], ranges: ['1.1.1.0/24', '1.0.0.0/24'], names: ['cloudflare'] },
  { name: 'Quad9', asns: ['AS19281'], ranges: ['9.9.9.0/24', '149.112.112.0/24'], names: ['quad9'] },
  { name: 'OpenDNS', asns: ['AS36692'], ranges: ['208.67.222.0/24', '208.67.220.0/24'], names: ['opendns', 'cisco'] },
  { name: 'NextDNS', asns: ['AS34939'], ranges: ['45.90.28.0/24', '45.90.30.0/24'], names: ['nextdns'] }
]

export function isPublicResolver(ip: string | null, asn: string | null): boolean {
  const text = (asn || '').toLowerCase()
  const numbers = asnNumbers(text)
  for (const resolver of PUBLIC_RESOLVERS) {
    if (numbers.some((item) => resolver.asns.includes(item))) return true
    if (ip && resolver.ranges.some((range) => inCidr(ip, range))) return true
    if (resolver.names.some((name) => text.includes(name))) return true
  }
  return false
}

export function parseEdns(body: string): DnsObservation | null {
  let data: unknown
  try {
    data = JSON.parse(body)
  } catch {
    return null
  }
  if (!data || typeof data !== 'object') return null
  const dns = (data as { dns?: { ip?: unknown; geo?: unknown; asn?: unknown } }).dns
  const ip = typeof dns?.ip === 'string' ? dns.ip : ''
  if (!ip) return null
  const geo = typeof dns?.geo === 'string' ? dns.geo : ''
  const country = geo.split(' - ')[0]?.trim() || null
  const asn = typeof dns?.asn === 'string' && dns.asn ? dns.asn : geo || null
  const row = { ip, country, asn }
  return { resolverIp: ip, resolverCountry: country, resolverAsn: asn, endpoint: 'https://edns.ip-api.com/json', error: null, resolvers: [row] }
}

export function parseDirectBaseline(body: string, at = Date.now()): DirectBaseline | null {
  let data: unknown
  try {
    data = JSON.parse(body)
  } catch {
    return null
  }
  if (!data || typeof data !== 'object') return null
  const record = data as { ip?: unknown; query?: unknown; as?: unknown; country?: unknown; dns?: { ip?: unknown; geo?: unknown; asn?: unknown } }
  const dns = record.dns
  const resolverIp = typeof dns?.ip === 'string' ? dns.ip : null
  const geo = typeof dns?.geo === 'string' ? dns.geo : ''
  const country = geo.split(' - ')[0]?.trim() || (typeof record.country === 'string' ? record.country : null)
  const asn =
    typeof dns?.asn === 'string' && dns.asn
      ? dns.asn
      : typeof record.as === 'string' && record.as
        ? record.as
        : geo || null
  const topIp = typeof record.ip === 'string' ? record.ip : typeof record.query === 'string' ? record.query : null
  const directIp = topIp && topIp !== resolverIp ? topIp : null
  if (!resolverIp && !directIp) return null
  return {
    directIp,
    directResolverIp: resolverIp,
    directResolverAsn: asn,
    directResolverCountry: country,
    at
  }
}

export async function readDirectBaseline(input: {
  fetchText: (url: string) => Promise<{ status: number; body: string }>
  now?: number
  cache?: { value: DirectBaseline; at: number } | null
}): Promise<{ baseline: DirectBaseline; cache: { value: DirectBaseline; at: number } | null }> {
  const now = input.now ?? Date.now()
  if (input.cache && now - input.cache.at < BASELINE_TTL_MS) {
    return { baseline: input.cache.value, cache: input.cache }
  }
  try {
    const response = await input.fetchText('https://edns.ip-api.com/json')
    if (response.status >= 200 && response.status < 300) {
      const parsed = parseDirectBaseline(response.body, now)
      if (parsed) {
        const cache = { value: parsed, at: now }
        return { baseline: parsed, cache }
      }
    }
  } catch {
    /* A failed baseline is not cached, so the next launch can try again. */
  }
  return {
    baseline: { directIp: null, directResolverIp: null, directResolverAsn: null, directResolverCountry: null, at: now },
    cache: input.cache ?? null
  }
}

export function parseBashWs(body: string): DnsObservation | null {
  let data: unknown
  try {
    data = JSON.parse(body)
  } catch {
    return null
  }
  if (!Array.isArray(data)) return null
  const resolvers = data
    .filter((row) => row && typeof row === 'object' && (row as { type?: string }).type === 'dns')
    .map((row) => {
      const item = row as { ip?: string; country?: string; country_name?: string; asn?: string }
      return {
        ip: item.ip || '',
        country: item.country_name || item.country || null,
        asn: item.asn || null
      }
    })
    .filter((row) => row.ip)
  const first = resolvers[0]
  if (!first) return null
  return {
    resolverIp: first.ip,
    resolverCountry: first.country,
    resolverAsn: first.asn,
    endpoint: 'https://bash.ws/dnsleak',
    error: null,
    resolvers
  }
}

export function providerMatch(resolverAsn: string | null, exitAsn: string | null, exitIsp: string | null): 'match' | 'mismatch' | 'unknown' {
  if (sameNetwork(resolverAsn, exitAsn) || sameNetwork(resolverAsn, exitIsp)) return 'match'
  const left = (resolverAsn || '').toLowerCase()
  const right = [exitAsn, exitIsp].filter(Boolean).join(' ').toLowerCase()
  if (!left || !right) return 'unknown'
  return 'mismatch'
}

export interface DnsJudgeInput {
  observation: DnsObservation | null
  exitIp: string | null
  exitCountry: string | null
  exitAsn?: string | null
  exitIsp?: string | null
  directIp: string | null
  directResolverIp?: string | null
  directResolverAsn?: string | null
  error?: string | null
}

export function judgeDnsLeak(input: DnsJudgeInput): DnsLeakResult {
  if (input.exitIp && input.directIp && input.exitIp === input.directIp) {
    return {
      verdict: 'leak',
      resolverIp: input.observation?.resolverIp ?? null,
      resolverCountry: input.observation?.resolverCountry ?? null,
      resolverAsn: input.observation?.resolverAsn ?? null,
      endpoint: input.observation?.endpoint ?? null,
      error: null,
      detail: `Exit ${input.exitIp} is this computer’s direct IP. Traffic is not leaving through the proxy.`
    }
  }
  const observation = input.observation
  const rows = observation?.resolvers?.length
    ? observation.resolvers
    : observation?.resolverIp
      ? [{ ip: observation.resolverIp, country: observation.resolverCountry, asn: observation.resolverAsn }]
      : []
  if (!rows.length) {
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
  const ranked = rows.map((row) => ({ row, verdict: classifyResolver(row, input) }))
  const verdict = aggregate(ranked.map((item) => item.verdict))
  const focus = ranked.find((item) => item.verdict === verdict) ?? ranked[0]
  const base = {
    resolverIp: focus.row.ip,
    resolverCountry: focus.row.country,
    resolverAsn: focus.row.asn,
    endpoint: observation?.endpoint ?? null,
    error: null
  }
  return { ...base, verdict, detail: detailFor(verdict, focus.row, input, rows.length) }
}

export async function readDnsLeak(input: {
  fetchText: (url: string) => Promise<{ status: number; body: string }>
  exitIp: string | null
  exitCountry: string | null
  exitAsn?: string | null
  exitIsp?: string | null
  directIp: string | null
  directResolverIp?: string | null
  directResolverAsn?: string | null
  id?: string
}): Promise<DnsLeakResult> {
  const errors: string[] = []
  const judge = (observation: DnsObservation | null, error?: string) =>
    judgeDnsLeak({
      observation,
      exitIp: input.exitIp,
      exitCountry: input.exitCountry,
      exitAsn: input.exitAsn,
      exitIsp: input.exitIsp,
      directIp: input.directIp,
      directResolverIp: input.directResolverIp,
      directResolverAsn: input.directResolverAsn,
      error
    })
  try {
    const edns = await input.fetchText('https://edns.ip-api.com/json')
    if (edns.status >= 200 && edns.status < 300) {
      const parsed = parseEdns(edns.body)
      if (parsed) return judge(parsed)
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
      if (parsed) return judge(parsed)
      errors.push('bash.ws returned no DNS resolver')
    } else {
      errors.push(`bash.ws returned HTTP ${bash.status}`)
    }
  } catch (error) {
    errors.push(error instanceof Error ? error.message : 'bash.ws could not be reached')
  }
  return judge(null, errors.join(' '))
}

function classifyResolver(row: DnsResolverRow, input: DnsJudgeInput): DnsVerdict {
  if (input.directIp && row.ip === input.directIp) return 'leak'
  if (input.directResolverIp && row.ip === input.directResolverIp) return 'leak'
  const publicResolver = isPublicResolver(row.ip, row.asn)
  if (
    input.directResolverAsn &&
    sameNetwork(row.asn, input.directResolverAsn) &&
    !sameNetwork(row.asn, input.exitAsn) &&
    !sameNetwork(row.asn, input.exitIsp) &&
    !publicResolver
  ) {
    return 'leak'
  }
  if ((input.exitIp && row.ip === input.exitIp) || sameNetwork(row.asn, input.exitAsn) || sameNetwork(row.asn, input.exitIsp)) {
    return 'pass'
  }
  if (publicResolver) return 'info'
  const resolverCountry = normalizeCountry(row.country)
  const exitCountry = normalizeCountry(input.exitCountry)
  if (resolverCountry && exitCountry && resolverCountry === exitCountry) return 'info'
  return 'warn'
}

function aggregate(verdicts: DnsVerdict[]): DnsVerdict {
  if (verdicts.includes('leak')) return 'leak'
  if (verdicts.includes('warn')) return 'warn'
  if (verdicts.includes('pass')) return 'pass'
  if (verdicts.includes('info')) return 'info'
  return 'unreachable'
}

function detailFor(verdict: DnsVerdict, row: DnsResolverRow, input: DnsJudgeInput, count: number): string {
  const extra = count > 1 ? ` ${count} resolvers were reported.` : ''
  if (verdict === 'leak') {
    if (input.directIp && row.ip === input.directIp) return `Resolver ${row.ip} is this computer’s direct IP. DNS is not staying inside the proxy.${extra}`
    if (input.directResolverIp && row.ip === input.directResolverIp) return `Resolver ${row.ip} is this computer’s own resolver. DNS is not staying inside the proxy.${extra}`
    return `Resolver ${row.ip} matches this computer’s resolver network. DNS is not staying inside the proxy.${extra}`
  }
  if (verdict === 'pass') return `Resolver ${row.ip} matches the proxy exit.${extra}`
  if (verdict === 'info') {
    if (isPublicResolver(row.ip, row.asn)) return `Resolver ${row.ip} is a public DNS service${row.asn ? ` (${row.asn})` : ''}. That is not this computer’s resolver.${extra}`
    return `Resolver ${row.ip} is in ${row.country || 'the proxy country'} and is not this computer’s resolver.${extra}`
  }
  return `Resolver ${row.ip} is in ${row.country || 'another country'}, while the proxy exit is ${input.exitCountry || 'unknown'}. This can be the provider’s DNS.${extra}`
}

function sameNetwork(left: string | null | undefined, right: string | null | undefined): boolean {
  const a = (left || '').toLowerCase().trim()
  const b = (right || '').toLowerCase().trim()
  if (!a || !b) return false
  const aAs = asnNumbers(a)
  const bAs = asnNumbers(b)
  if (aAs.length && bAs.length) return aAs.some((item) => bAs.includes(item))
  if (a.length >= 4 && b.includes(a)) return true
  if (b.length >= 4 && a.includes(b)) return true
  return false
}

function asnNumbers(value: string): string[] {
  return (value.toUpperCase().match(/\bAS\d+\b/g) ?? []).map((item) => item.toUpperCase())
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.')
  if (parts.length !== 4) return null
  let value = 0
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const octet = Number(part)
    if (octet > 255) return null
    value = ((value << 8) + octet) >>> 0
  }
  return value
}

function inCidr(ip: string, cidr: string): boolean {
  const [base, bitsText] = cidr.split('/')
  const address = ipv4ToInt(ip)
  const network = ipv4ToInt(base)
  if (address === null || network === null) return false
  const bits = Number(bitsText)
  if (!Number.isInteger(bits) || bits < 0 || bits > 32) return false
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0
  return (address & mask) === (network & mask)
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
