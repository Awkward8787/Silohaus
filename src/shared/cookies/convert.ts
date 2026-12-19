import type { CookieRecord } from '../types'

const SAME_SITE = new Set(['Lax', 'Strict', 'None'])

function sameSite(value: unknown): CookieRecord['sameSite'] {
  return typeof value === 'string' && SAME_SITE.has(value) ? (value as CookieRecord['sameSite']) : 'Lax'
}

function asRecord(value: unknown): CookieRecord | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  const domain = stringValue(row.domain) || stringValue(row.host)
  const name = stringValue(row.name)
  if (!domain || !name) return null
  const expires = numberValue(row.expirationDate) || numberValue(row.expires) || numberValue(row.expiry) || 0
  return {
    domain,
    name,
    value: stringValue(row.value),
    path: stringValue(row.path) || '/',
    expires,
    httpOnly: Boolean(row.httpOnly ?? row.isHttpOnly),
    secure: Boolean(row.secure ?? row.isSecure),
    sameSite: sameSite(row.sameSite)
  }
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function numberValue(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

export function parseCookies(text: string): CookieRecord[] {
  const trimmed = text.trim()
  if (!trimmed) return []
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return parseJson(trimmed)
  return parseNetscape(trimmed)
}

function parseJson(text: string): CookieRecord[] {
  const data: unknown = JSON.parse(text)
  const list = Array.isArray(data)
    ? data
    : data && typeof data === 'object' && Array.isArray((data as { cookies?: unknown }).cookies)
      ? (data as { cookies: unknown[] }).cookies
      : null
  if (!list) throw new Error('Cookie JSON must be an array or an object with a cookies array.')
  return list.map(asRecord).filter((item): item is CookieRecord => item !== null)
}

function parseNetscape(text: string): CookieRecord[] {
  const cookies: CookieRecord[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || (line.startsWith('#') && !line.startsWith('#HttpOnly_'))) continue
    const httpOnly = line.startsWith('#HttpOnly_')
    const body = httpOnly ? line.slice('#HttpOnly_'.length) : line
    const parts = body.split('\t')
    if (parts.length < 7) continue
    cookies.push({
      domain: parts[0],
      name: parts[5],
      value: parts.slice(6).join('\t'),
      path: parts[2] || '/',
      expires: Number(parts[4]) || 0,
      httpOnly,
      secure: parts[3].toUpperCase() === 'TRUE',
      sameSite: 'Lax'
    })
  }
  return cookies
}

export type CookieFormat = 'json' | 'mozilla' | 'netscape'

export function formatCookies(cookies: CookieRecord[], format: CookieFormat): string {
  if (format === 'netscape') {
    const lines = ['# Netscape HTTP Cookie File']
    for (const cookie of cookies) {
      const domain = cookie.httpOnly ? `#HttpOnly_${cookie.domain}` : cookie.domain
      const include = cookie.domain.startsWith('.') ? 'TRUE' : 'FALSE'
      lines.push(
        [domain, include, cookie.path, cookie.secure ? 'TRUE' : 'FALSE', String(Math.floor(cookie.expires)), cookie.name, cookie.value].join('\t')
      )
    }
    return lines.join('\n') + '\n'
  }
  if (format === 'mozilla') {
    return JSON.stringify(
      {
        cookies: cookies.map((cookie) => ({
          host: cookie.domain,
          name: cookie.name,
          value: cookie.value,
          path: cookie.path,
          expiry: cookie.expires,
          isHttpOnly: cookie.httpOnly,
          isSecure: cookie.secure,
          sameSite: cookie.sameSite
        }))
      },
      null,
      2
    )
  }
  return JSON.stringify(cookies, null, 2)
}
