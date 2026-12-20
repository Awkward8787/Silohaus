import type { CheckResult, FailureReason, ParsedProxy, ProxyProtocol } from '../types'

export const CHECK_ENDPOINTS = [
  'https://ipinfo.io/json',
  'http://ip-api.com/json/?fields=status,message,query,country,countryCode,regionName,city,isp,as,timezone,lat,lon',
  'https://ipapi.co/json/'
]

export interface GeoFetch {
  status: number
  body: string
  latencyMs: number
}

export interface CheckTransport {
  fetchGeo(proxy: ParsedProxy, url: string, timeoutMs: number): Promise<GeoFetch>
}

export function classifyProxyError(error: unknown): { reason: FailureReason; detail: string } {
  const err = error as { code?: string; message?: string; status?: number; cause?: { code?: string; message?: string } }
  const code = String(err?.code || err?.cause?.code || '')
  const message = `${err?.message ?? ''} ${err?.cause?.message ?? ''}`
  if (code === 'ABORT' || code === 'UND_ERR_CONNECT_TIMEOUT' || /timeout|timed out/i.test(message)) {
    return { reason: 'timeout', detail: 'The proxy did not respond before the timeout.' }
  }
  if (err?.status === 407 || code === 'AUTH' || /\b407\b/.test(message)) {
    return { reason: 'auth', detail: 'The proxy rejected the username or password.' }
  }
  if (code === 'ECONNREFUSED' || code === 'ECONNRESET') {
    return { reason: 'refused', detail: 'The proxy refused the connection.' }
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'DNS') {
    return { reason: 'dns', detail: 'The proxy hostname did not resolve.' }
  }
  if (code === 'FORWARDER') return { reason: 'forwarder', detail: 'The local forwarder closed before the check finished.' }
  if (/fetch failed|und_err|socket|other side closed|network/i.test(message) || code.startsWith('UND_ERR')) {
    return { reason: 'unknown', detail: 'The proxy did not answer. Check the host, port, and credentials.' }
  }
  return { reason: 'unknown', detail: 'The proxy check did not finish.' }
}

export function parseGeo(body: string): Omit<
  CheckResult,
  'ok' | 'checkedAt' | 'latencyMs' | 'protocol' | 'failureReason' | 'failureDetail' | 'matchesDirect' | 'endpoint' | 'dns'
> | null {
  let data: Record<string, unknown>
  try {
    data = JSON.parse(body) as Record<string, unknown>
  } catch {
    return null
  }
  if (data.status === 'fail') return null
  const ip = stringField(data.ip) || stringField(data.query)
  if (!ip) return null
  const loc = stringField(data.loc).split(',')
  return {
    exitIp: ip,
    country: stringField(data.countryCode) || stringField(data.country_code) || stringField(data.country) || null,
    region: stringField(data.regionName) || stringField(data.region) || null,
    city: stringField(data.city) || null,
    isp: stringField(data.isp) || stringField(data.org) || null,
    asn: stringField(data.as) || stringField(data.asn) || null,
    timezone: stringField(data.timezone) || null,
    latitude: numberField(data.lat) ?? numberField(data.latitude) ?? numberFrom(loc[0]),
    longitude: numberField(data.lon) ?? numberField(data.longitude) ?? numberFrom(loc[1])
  }
}

function stringField(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function numberField(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function numberFrom(value: string | undefined): number | null {
  if (!value) return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

export async function runProxyCheck(input: {
  proxy: ParsedProxy
  timeoutMs: number
  now?: number
  endpoints?: string[]
  directIp?: string | null
  compareDirectIp?: boolean
  directIpRequired?: boolean
  locksPassed?: boolean
  acknowledgeUnknownDirect?: boolean
  transport: CheckTransport
}): Promise<CheckResult> {
  if (input.compareDirectIp && input.directIpRequired && !input.directIp && !(input.locksPassed && input.acknowledgeUnknownDirect)) {
    return fail(
      input,
      'direct_unknown',
      'The direct IP could not be read. The proxy check cannot prove this computer’s address is hidden.',
      null
    )
  }
  const endpoints = input.endpoints ?? CHECK_ENDPOINTS
  const failures: string[] = []
  const reasons: FailureReason[] = []
  for (const endpoint of endpoints) {
    try {
      const response = await input.transport.fetchGeo(input.proxy, endpoint, input.timeoutMs)
      if (response.status === 407) {
        return fail(input, 'auth', 'The proxy rejected the username or password (407).', endpoint)
      }
      const geo = parseGeo(response.body)
      if (!geo) {
        failures.push(`${endpoint} returned no IP`)
        continue
      }
      if (input.compareDirectIp && input.directIp && geo.exitIp === input.directIp) {
        return {
          ...blank(input.proxy.protocol, input.now ?? Date.now()),
          ...geo,
          ok: false,
          latencyMs: response.latencyMs,
          failureReason: 'direct_match',
          failureDetail: 'The proxied IP matches the direct connection. The proxy was not used.',
          matchesDirect: true,
          endpoint
        }
      }
      return {
        ...blank(input.proxy.protocol, input.now ?? Date.now()),
        ...geo,
        ok: true,
        latencyMs: response.latencyMs,
        matchesDirect: input.directIp ? geo.exitIp !== input.directIp : null,
        endpoint
      }
    } catch (error) {
      const classified = classifyProxyError(error)
      if (classified.reason === 'auth' || classified.reason === 'timeout') {
        return fail(input, classified.reason, classified.detail, endpoint)
      }
      reasons.push(classified.reason)
      failures.push(classified.detail)
    }
  }
  const unique = [...new Set(failures)]
  if (reasons.length > 0 && reasons.every((reason) => reason === reasons[0]) && reasons[0] !== 'unknown') {
    return fail(input, reasons[0], unique[0], null)
  }
  return fail(input, 'empty', unique.join(' ') || 'No lookup endpoint returned an IP.', null)
}

function fail(
  input: { proxy: ParsedProxy; now?: number },
  reason: FailureReason,
  detail: string,
  endpoint: string | null
): CheckResult {
  return {
    ...blank(input.proxy.protocol, input.now ?? Date.now()),
    ok: false,
    failureReason: reason,
    failureDetail: detail,
    endpoint
  }
}

function blank(protocol: ProxyProtocol, checkedAt: number): CheckResult {
  return {
    ok: false,
    checkedAt,
    exitIp: null,
    country: null,
    region: null,
    city: null,
    isp: null,
    asn: null,
    timezone: null,
    latitude: null,
    longitude: null,
    latencyMs: null,
    protocol,
    failureReason: null,
    failureDetail: null,
    matchesDirect: null,
    endpoint: null,
    dns: null
  }
}

export async function mapPool<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let cursor = 0
  async function run(): Promise<void> {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      results[index] = await worker(items[index])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()))
  return results
}
