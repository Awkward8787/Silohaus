import { describe, expect, it } from 'vitest'
import { routeApi, type ApiDeps } from './route'

const deps: ApiDeps = {
  token: 'secret-token',
  version: '0.1.0',
  active: () => [{ uuid: '1' }],
  start: async (body) => ({ ws_endpoint: 'ws://127.0.0.1/devtools', uuid: body.uuid }),
  stop: async () => ({ ok: true }),
  oneTime: async () => ({ uuid: 'once', ws_endpoint: 'ws://once' }),
  check: async () => ({ ok: true }),
  fingerprint: (id, key) => (id === 'p1' && key === 'k1' ? { status: 200, html: '<p>check</p>' } : null)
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
})
