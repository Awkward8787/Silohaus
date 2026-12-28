import { describe, expect, it } from 'vitest'
import { ApiHttpError, routeApi, type ApiDeps } from './route'

const deps: ApiDeps = {
  token: 'secret-token',
  version: '0.1.0',
  active: () => [{ uuid: '1' }],
  start: async (body) => ({ ws_endpoint: 'ws://127.0.0.1/devtools', uuid: body.uuid }),
  stop: async () => ({ ok: true }),
  oneTime: async () => ({ uuid: 'once', ws_endpoint: 'ws://once' }),
  check: async () => ({ ok: true }),
  fingerprint: (id, key) => (id === 'p1' && key === 'k1' ? { status: 200, html: '<p>check</p>' } : null),
  listProxies: () => [{ id: 'px-1', host: '1.2.3.4' }],
  createProxy: async (body) => ({ id: 'px-2', raw: body.raw }),
  deleteProxy: async (id) => ({ deleted: id }),
  deleteProfile: async (id) => {
    if (id === 'protected') throw new ApiHttpError(403, 'This profile is protected from the API')
    return { ok: true }
  },
  cookieRobot: async (body) => ({ ok: true, uuid: body.uuid, cookiesCollected: 3 })
}

describe('local API routes', () => {
  it('rejects a missing token and accepts the bearer token', async () => {
    const denied = await routeApi({ method: 'GET', url: '/api/version', headers: {}, body: '' }, deps)
    expect(denied.status).toBe(401)
    const ok = await routeApi(
      { method: 'GET', url: '/api/version', headers: { authorization: 'Bearer secret-token' }, body: '' },
      deps
    )
    expect(ok.body).toEqual({ version: '0.1.0' })
  })

  it('starts a profile and serves the check page only with its launch key', async () => {
    const started = await routeApi(
      {
        method: 'POST',
        url: '/api/profiles/start',
        headers: { 'x-silohaus-token': 'secret-token' },
        body: JSON.stringify({ uuid: 'abc' })
      },
      deps
    )
    expect(started.body).toMatchObject({ ws_endpoint: expect.stringContaining('devtools'), uuid: 'abc' })
    const page = await routeApi({ method: 'GET', url: '/fingerprint/p1?k=k1', headers: {}, body: '' }, deps)
    expect(page.contentType).toContain('text/html')
    const missing = await routeApi({ method: 'GET', url: '/fingerprint/p1?k=no', headers: {}, body: '' }, deps)
    expect(missing.status).toBe(404)
  })

  it('supports proxy CRUD, cookie robot, and returns 403 on ApiHttpError', async () => {
    const headers = { authorization: 'Bearer secret-token' }
    const listed = await routeApi({ method: 'GET', url: '/api/proxies', headers, body: '' }, deps)
    expect(listed.status).toBe(200)
    expect(listed.body).toEqual({ proxies: [{ id: 'px-1', host: '1.2.3.4' }] })

    const created = await routeApi({ method: 'POST', url: '/api/proxies', headers, body: JSON.stringify({ raw: 'http://1.2.3.4:8080' }) }, deps)
    expect(created.status).toBe(200)
    expect(created.body).toEqual({ id: 'px-2', raw: 'http://1.2.3.4:8080' })

    const deleted = await routeApi({ method: 'DELETE', url: '/api/proxies/px-1', headers, body: '' }, deps)
    expect(deleted.status).toBe(200)
    expect(deleted.body).toEqual({ deleted: 'px-1' })

    const blocked = await routeApi({ method: 'DELETE', url: '/api/profiles/protected', headers, body: '' }, deps)
    expect(blocked.status).toBe(403)
    expect(blocked.body).toEqual({ error: 'This profile is protected from the API' })

    const robot = await routeApi({ method: 'POST', url: '/api/profiles/cookie-robot', headers, body: JSON.stringify({ uuid: 'p1', urls: ['https://example.com'] }) }, deps)
    expect(robot.status).toBe(200)
    expect(robot.body).toMatchObject({ ok: true, cookiesCollected: 3 })
  })
})
