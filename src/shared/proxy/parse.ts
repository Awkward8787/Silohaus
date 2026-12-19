import type { ParsedProxy, ProxyProtocol } from '../types'

const PROTOCOLS: ProxyProtocol[] = ['http', 'https', 'socks4', 'socks5']

export class ProxyParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProxyParseError'
  }
}

function isProtocol(value: string): value is ProxyProtocol {
  return (PROTOCOLS as string[]).includes(value)
}

function isPort(value: string | undefined): boolean {
  if (!value || !/^\d+$/.test(value)) return false
  const port = Number(value)
  return port >= 1 && port <= 65535
}

function looksLikeHost(value: string): boolean {
  if (!value || value.length > 253 || /\s/.test(value)) return false
  return value === 'localhost' || value.includes('.') || value.startsWith('[')
}

/** SOCKS5h and SOCKS4a send the hostname to the proxy. Plain socks5/socks4 resolve it here. */
export function upstreamScheme(protocol: ProxyProtocol): string {
  if (protocol === 'socks5') return 'socks5h'
  if (protocol === 'socks4') return 'socks4a'
  return protocol
}

export function upstreamProxyUrl(proxy: ParsedProxy): string {
  const auth =
    proxy.username !== undefined
      ? `${encodeURIComponent(proxy.username)}:${encodeURIComponent(proxy.password ?? '')}@`
      : ''
  return `${upstreamScheme(proxy.protocol)}://${auth}${proxy.host}:${proxy.port}`
}

export function parseProxy(input: string, defaultProtocol: ProxyProtocol = 'http'): ParsedProxy {
  const text = input.trim()
  if (!text) throw new ProxyParseError('Proxy string is empty')

  let protocol = defaultProtocol
  let rest = text
  const scheme = text.match(/^([a-z0-9]+):\/\//i)
  if (scheme) {
    const name = scheme[1].toLowerCase()
    if (!isProtocol(name)) throw new ProxyParseError(`Unsupported protocol “${name}”`)
    protocol = name
    rest = text.slice(scheme[0].length)
  }

  if (rest.includes('@')) {
    const at = rest.lastIndexOf('@')
    const userinfo = rest.slice(0, at)
    const hostport = rest.slice(at + 1)
    const colon = userinfo.indexOf(':')
    const username = decodeURIComponent(colon === -1 ? userinfo : userinfo.slice(0, colon))
    const password = colon === -1 ? undefined : decodeURIComponent(userinfo.slice(colon + 1))
    const host = splitHostPort(hostport)
    return clean({ protocol, ...host, username, password })
  }

  const parts = splitColons(rest)
  if (parts.length === 2 && isPort(parts[1])) {
    return clean({ protocol, host: stripBrackets(parts[0]), port: Number(parts[1]) })
  }
  if (parts.length === 4 && isPort(parts[1]) && looksLikeHost(parts[0])) {
    return clean({
      protocol,
      host: stripBrackets(parts[0]),
      port: Number(parts[1]),
      username: parts[2],
      password: parts[3]
    })
  }
  if (parts.length === 4 && isPort(parts[3]) && looksLikeHost(parts[2])) {
    return clean({
      protocol,
      username: parts[0],
      password: parts[1],
      host: stripBrackets(parts[2]),
      port: Number(parts[3])
    })
  }
  throw new ProxyParseError('Could not read this proxy. Use host:port, user:pass@host:port, or a protocol URL.')
}

function splitHostPort(value: string): { host: string; port: number } {
  const match = value.match(/^(\[[^\]]+\]|[^:]+):(\d+)$/)
  if (!match || !isPort(match[2])) throw new ProxyParseError('Host or port is missing')
  return { host: stripBrackets(match[1]), port: Number(match[2]) }
}

function splitColons(value: string): string[] {
  if (value.startsWith('[')) {
    const end = value.indexOf(']')
    if (end === -1) return value.split(':')
    return [value.slice(0, end + 1), ...value.slice(end + 2).split(':')]
  }
  return value.split(':')
}

function stripBrackets(host: string): string {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host
}

function clean(proxy: ParsedProxy): ParsedProxy {
  if (!proxy.host) throw new ProxyParseError('Host is missing')
  if (!isPort(String(proxy.port))) throw new ProxyParseError('Port is not valid')
  const next: ParsedProxy = { protocol: proxy.protocol, host: proxy.host, port: proxy.port }
  if (proxy.username) next.username = proxy.username
  if (proxy.password !== undefined && proxy.username) next.password = proxy.password
  return next
}

export interface ProxyImport {
  proxies: Array<ParsedProxy & { name: string }>
  errors: Array<{ line: number; text: string; message: string }>
}

export function parseProxyList(
  text: string,
  options?: { defaultProtocol?: ProxyProtocol; namePrefix?: string }
): ProxyImport {
  const prefix = options?.namePrefix?.trim() || 'Proxy'
  const proxies: ProxyImport['proxies'] = []
  const errors: ProxyImport['errors'] = []
  const lines = text.split(/\r?\n/)
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].trim()
    if (!line || line.startsWith('#')) continue
    try {
      const parsed = parseProxy(line, options?.defaultProtocol ?? 'http')
      proxies.push({ ...parsed, name: `${prefix} ${proxies.length + 1}` })
    } catch (error) {
      errors.push({
        line: index + 1,
        text: line,
        message: error instanceof Error ? error.message : 'Could not read this line'
      })
    }
  }
  return { proxies, errors }
}
