export interface ApiResult {
  status: number
  body: unknown
  contentType: string
}

export class ApiHttpError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message)
  }
}

export interface ApiDeps {
  token: string
  version: string
  active: () => unknown
  start: (body: Record<string, unknown>) => Promise<unknown>
  stop: (body: Record<string, unknown>) => Promise<unknown>
  oneTime: (body: Record<string, unknown>) => Promise<unknown>
  check: (body: Record<string, unknown>) => Promise<unknown>
  fingerprint: (id: string, key: string | null) => { status: number; html: string } | null
  listProfiles?: () => unknown
  getProfile?: (id: string) => unknown
  createProfile?: (body: Record<string, unknown>) => Promise<unknown>
  updateProfile?: (id: string, body: Record<string, unknown>) => Promise<unknown>
  deleteProfile?: (id: string) => Promise<unknown>
  listProxies?: () => unknown
  createProxy?: (body: Record<string, unknown>) => Promise<unknown>
  deleteProxy?: (id: string) => Promise<unknown>
  cookieRobot?: (body: Record<string, unknown>) => Promise<unknown>
}

export async function routeApi(
  request: { method: string; url: string; headers: Record<string, string | undefined>; body: string },
  deps: ApiDeps
): Promise<ApiResult> {
  const url = new URL(request.url, 'http://127.0.0.1')
  if (request.method === 'GET' && url.pathname.startsWith('/fingerprint/')) {
    const id = decodeURIComponent(url.pathname.slice('/fingerprint/'.length))
    const page = deps.fingerprint(id, url.searchParams.get('k'))
    if (!page) return json(404, { error: 'Check page not found' })
    return { status: page.status, body: page.html, contentType: 'text/html; charset=utf-8' }
  }
  if (!authorized(request.headers, deps.token)) return json(401, { error: 'Token required' })
  let body: Record<string, unknown> = {}
  if (request.body) {
    try {
      body = JSON.parse(request.body) as Record<string, unknown>
    } catch {
      return json(400, { error: 'Request body is not JSON' })
    }
  }

  try {
    if (request.method === 'GET' && url.pathname === '/api/version') return json(200, { version: deps.version })
    if (request.method === 'GET' && url.pathname === '/api/profiles/active') return json(200, { profiles: deps.active() })
    if (request.method === 'GET' && url.pathname === '/api/profiles') return json(200, { profiles: deps.listProfiles ? deps.listProfiles() : [] })
    const profileId = url.pathname.startsWith('/api/profiles/') ? decodeURIComponent(url.pathname.slice('/api/profiles/'.length)) : ''
    const reserved = new Set(['active', 'start', 'stop', 'one-time', 'cookie-robot'])
    if (request.method === 'GET' && profileId && !reserved.has(profileId)) {
      if (!deps.getProfile) return json(404, { error: 'Not found' })
      const profile = deps.getProfile(profileId)
      if (!profile) return json(404, { error: 'Profile not found' })
      return json(200, profile)
    }
    if (request.method === 'POST' && url.pathname === '/api/profiles') {
      if (!deps.createProfile) return json(404, { error: 'Not found' })
      return respond(await deps.createProfile(body))
    }
    if ((request.method === 'PATCH' || request.method === 'PUT') && profileId && !reserved.has(profileId)) {
      if (!deps.updateProfile) return json(404, { error: 'Not found' })
      return respond(await deps.updateProfile(profileId, body))
    }
    if (request.method === 'DELETE' && profileId && !reserved.has(profileId)) {
      if (!deps.deleteProfile) return json(404, { error: 'Not found' })
      return respond(await deps.deleteProfile(profileId))
    }
    if (request.method === 'POST' && url.pathname === '/api/profiles/start') return respond(await deps.start(body))
    if (request.method === 'POST' && url.pathname === '/api/profiles/stop') return respond(await deps.stop(body))
    if (request.method === 'POST' && url.pathname === '/api/profiles/one-time') return respond(await deps.oneTime(body))
    if (request.method === 'POST' && url.pathname === '/api/profiles/cookie-robot') {
      if (!deps.cookieRobot) return json(404, { error: 'Not found' })
      return respond(await deps.cookieRobot(body))
    }

    if (request.method === 'GET' && url.pathname === '/api/proxies') {
      if (!deps.listProxies) return json(404, { error: 'Not found' })
      return json(200, { proxies: deps.listProxies() })
    }
    if (request.method === 'POST' && url.pathname === '/api/proxies') {
      if (!deps.createProxy) return json(404, { error: 'Not found' })
      return respond(await deps.createProxy(body))
    }
    if (request.method === 'POST' && url.pathname === '/api/proxies/check') return respond(await deps.check(body))
    const proxyId = url.pathname.startsWith('/api/proxies/') ? decodeURIComponent(url.pathname.slice('/api/proxies/'.length)) : ''
    if (request.method === 'DELETE' && proxyId && proxyId !== 'check') {
      if (!deps.deleteProxy) return json(404, { error: 'Not found' })
      return respond(await deps.deleteProxy(proxyId))
    }
    return json(404, { error: 'Not found' })
  } catch (error) {
    if (error instanceof ApiHttpError) return json(error.status, { error: error.message })
    const message = error instanceof Error ? error.message : 'Internal error'
    return json(400, { error: message })
  }
}

function respond(result: unknown): ApiResult {
  if (result && typeof result === 'object' && '__status' in result && typeof (result as { __status?: unknown }).__status === 'number') {
    const { __status, ...rest } = result as Record<string, unknown>
    return json(__status as number, rest)
  }
  return json(200, result)
}

function authorized(headers: Record<string, string | undefined>, token: string): boolean {
  const header = headers.authorization || headers.Authorization || ''
  const bearer = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : ''
  const alt = headers['x-silohaus-token'] || headers['X-Silohaus-Token'] || ''
  return Boolean(token) && (bearer === token || alt === token)
}

function json(status: number, body: unknown): ApiResult {
  return { status, body, contentType: 'application/json; charset=utf-8' }
}
