import { describe, expect, it } from 'vitest'
import { formatCookies, parseCookies } from './convert'

const json = JSON.stringify([
  {
    domain: '.example.com',
    name: 'sid',
    value: 'abc',
    path: '/',
    expirationDate: 200,
    httpOnly: true,
    secure: true,
    sameSite: 'Lax'
  }
])

describe('cookies', () => {
  it('reads extension JSON, Mozilla raw JSON, and Netscape', () => {
    expect(parseCookies(json)[0]).toMatchObject({ name: 'sid', httpOnly: true, expires: 200 })
    const mozilla = JSON.stringify({ cookies: [{ host: '.example.com', name: 'a', value: 'b', path: '/', expiry: 10, isSecure: true }] })
    expect(parseCookies(mozilla)[0]).toMatchObject({ domain: '.example.com', secure: true })
    const netscape = '# Netscape HTTP Cookie File\n#HttpOnly_.example.com\tTRUE\t/\tTRUE\t200\tsid\tabc\n'
    expect(parseCookies(netscape)[0]).toMatchObject({ httpOnly: true, name: 'sid', value: 'abc' })
  })

  it('round-trips Netscape and keeps a tab inside the value', () => {
    const parsed = parseCookies('#HttpOnly_.example.com\tTRUE\t/\tFALSE\t10\tname\ta\tb\n')
    expect(parsed[0].value).toBe('a\tb')
    const out = formatCookies(parsed, 'netscape')
    expect(parseCookies(out)[0].value).toBe('a\tb')
  })
})
